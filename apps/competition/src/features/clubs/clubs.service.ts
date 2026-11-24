import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { isUniqueViolation } from '../../common/utils';
import type { CreateClubDto } from './dto/create-club.dto';
import { Club } from './entities/club.entity';
import type { IClubChanges, IClubWithAthleteCount } from './types/clubs.types';

// Tên cột chứa số VĐV đang hoạt động trong kết quả thô của findClubsWithAthleteCount.
const ACTIVE_ATHLETE_COUNT_COLUMN = 'active_athlete_count';

// Một dòng kết quả thô: TypeORM đặt tên cột id của bí danh "club" là club_id.
interface IClubCountRow {
  club_id: number;
  [ACTIVE_ATHLETE_COUNT_COLUMN]: string;
}

// Danh mục CLB do BTC quản lý. Xóa là xóa mềm: findOne/find tự bỏ CLB đã xóa; update() thì phải tự lọc deletedAt.
@Injectable()
export class ClubsService {
  constructor(
    @InjectRepository(Club) private readonly clubs: Repository<Club>,
  ) {}

  // Trả mọi CLB chưa xóa theo tên A→Z, mỗi CLB kèm số VĐV đang hoạt động.
  listClubs(): Promise<IClubWithAthleteCount[]> {
    return this.findClubsWithAthleteCount();
  }

  // Trả một CLB kèm số VĐV đang hoạt động; không có thì 404 CLUB_NOT_FOUND.
  async getClub(id: number): Promise<IClubWithAthleteCount> {
    const [found] = await this.findClubsWithAthleteCount(id);
    if (!found) throw new NotFoundException('CLUB_NOT_FOUND');
    return found;
  }

  // Thêm CLB, trả CLB vừa tạo; tên viết tắt trùng CLB khác thì 409 CLUB_SHORT_NAME_EXISTS.
  async createClub(input: CreateClubDto): Promise<IClubWithAthleteCount> {
    const club = this.clubs.create({
      name: input.name,
      shortName: input.short_name ?? '',
      city: input.city ?? '',
      contactName: input.contact_name ?? '',
      contactPhone: input.contact_phone ?? '',
      email: input.email ?? '',
    });
    try {
      await this.clubs.save(club);
    } catch (err) {
      // Không kiểm "tên viết tắt có chưa" trước rồi mới ghi: 2 request cùng lúc sẽ cùng lọt. Để unique index chặn.
      if (isUniqueViolation(err)) {
        throw new ConflictException('CLUB_SHORT_NAME_EXISTS');
      }
      throw err;
    }
    return { club, activeAthleteCount: 0 };
  }

  // Sửa CLB chưa xóa, trả CLB sau khi sửa; body rỗng thì 400, không có thì 404, tên viết tắt trùng thì 409.
  async updateClub(
    id: number,
    changes: IClubChanges,
  ): Promise<IClubWithAthleteCount> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    try {
      // update() không tự lọc dòng đã xóa: điều kiện deletedAt IsNull() đặt ngay trong câu UPDATE.
      const result = await this.clubs.update(
        { id, deletedAt: IsNull() },
        changes,
      );
      if (!result.affected) throw new NotFoundException('CLUB_NOT_FOUND');
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('CLUB_SHORT_NAME_EXISTS');
      }
      throw err;
    }
    return this.getClub(id);
  }

  // Xóa mềm CLB; không có thì 404, còn VĐV chưa xóa thì 409 CLUB_IN_USE (BTC xóa hoặc chuyển VĐV trước).
  async deleteClub(id: number): Promise<void> {
    const club = await this.clubs.findOneBy({ id });
    if (!club) throw new NotFoundException('CLUB_NOT_FOUND');
    // Khóa ngoại RESTRICT chỉ chặn xóa cứng, không chặn xóa mềm nên phải đếm VĐV ở đây.
    const athleteCount = await this.clubs
      .createQueryBuilder('club')
      .innerJoin('club.athletes', 'athlete')
      .where('club.id = :id', { id })
      .getCount();
    if (athleteCount > 0) throw new ConflictException('CLUB_IN_USE');
    await this.clubs.softDelete({ id });
  }

  // Đọc CLB (một CLB khi có id, mọi CLB khi không) kèm số VĐV đang hoạt động, một câu SQL.
  // Đếm qua quan hệ Club.athletes bằng tên thuộc tính: đổi entity Athlete thì TypeORM báo lỗi ngay, không để SQL hỏng
  // âm thầm. leftJoin để CLB chưa có VĐV vẫn hiện với số 0.
  private async findClubsWithAthleteCount(
    id?: number,
  ): Promise<IClubWithAthleteCount[]> {
    const query = this.clubs
      .createQueryBuilder('club')
      .leftJoin('club.athletes', 'athlete', 'athlete.isActive = :isActive', {
        isActive: true,
      })
      .addSelect('COUNT(athlete.id)', ACTIVE_ATHLETE_COUNT_COLUMN)
      // Nhóm theo khóa chính nên Postgres cho chọn mọi cột còn lại của clubs.
      .groupBy('club.id')
      .orderBy('club.name', 'ASC')
      .addOrderBy('club.id', 'ASC');
    if (id !== undefined) query.where('club.id = :id', { id });
    const { entities, raw } = await query.getRawAndEntities<IClubCountRow>();
    // Postgres trả COUNT kiểu bigint dưới dạng chuỗi; ghép theo id CLB, không dựa vào thứ tự dòng.
    const countByClubId = new Map(
      raw.map((row) => [row.club_id, Number(row[ACTIVE_ATHLETE_COUNT_COLUMN])]),
    );
    return entities.map((club) => ({
      club,
      activeAthleteCount: countByClubId.get(club.id) ?? 0,
    }));
  }
}
