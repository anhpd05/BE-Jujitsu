import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  type FindOptionsWhere,
  ILike,
  IsNull,
  Repository,
} from 'typeorm';
import type { IPage } from '../../common/types';
import { escapeLike } from '../../common/utils';
import { Club } from '../clubs/entities/club.entity';
import { stripCccdSignature } from '../uploads/cccd-image.service';
import type { CreateAthleteDto } from './dto/create-athlete.dto';
import { Athlete } from './entities/athlete.entity';
import type {
  IAthleteChanges,
  IAthleteListFilter,
} from './types/athletes.types';

// Hồ sơ gốc VĐV do BTC quản lý. Xóa là xóa mềm: find/findOne tự bỏ VĐV đã xóa; update() thì phải tự lọc deletedAt.
@Injectable()
export class AthletesService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Athlete) private readonly athletes: Repository<Athlete>,
    @InjectRepository(Club) private readonly clubs: Repository<Club>,
  ) {}

  // Trả một trang VĐV (mới tạo trước, kèm CLB), lọc theo CLB, trạng thái; search tìm trong họ tên hoặc CCCD.
  async listAthletes(filter: IAthleteListFilter): Promise<IPage<Athlete>> {
    const base: FindOptionsWhere<Athlete> = {};
    if (filter.clubId !== undefined) base.clubId = filter.clubId;
    if (filter.isActive !== undefined) base.isActive = filter.isActive;
    // where là mảng = OR: khớp họ tên HOẶC khớp CCCD, cả hai cùng điều kiện lọc còn lại.
    const where = filter.search
      ? [
          { ...base, fullName: ILike(`%${escapeLike(filter.search)}%`) },
          { ...base, cccd: ILike(`%${escapeLike(filter.search)}%`) },
        ]
      : base;
    const [items, total] = await this.athletes.findAndCount({
      where,
      relations: { club: true },
      // Thêm id để thứ tự luôn cố định khi nhiều VĐV cùng created_at: lật trang không lặp hay sót dòng.
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (filter.page - 1) * filter.limit,
      take: filter.limit,
    });
    return { items, total, page: filter.page, limit: filter.limit };
  }

  // Trả một VĐV kèm CLB; không có thì 404 ATHLETE_NOT_FOUND.
  async getAthlete(id: number): Promise<Athlete> {
    const athlete = await this.athletes.findOne({
      where: { id },
      relations: { club: true },
    });
    if (!athlete) throw new NotFoundException('ATHLETE_NOT_FOUND');
    return athlete;
  }

  // Thêm VĐV vào CLB `club_id`, trả VĐV vừa tạo; CLB không có hoặc đã xóa thì 404 CLUB_NOT_FOUND.
  async createAthlete(input: CreateAthleteDto): Promise<Athlete> {
    const club = await this.clubs.findOneBy({ id: input.club_id });
    if (!club) throw new NotFoundException('CLUB_NOT_FOUND');
    const athlete = await this.athletes.save(
      this.athletes.create({
        clubId: club.id,
        fullName: input.full_name,
        gender: input.gender,
        dob: input.dob ?? null,
        cccd: input.cccd ?? '',
        cccdFront: stripCccdSignature(input.cccd_front_url ?? null),
        cccdBack: stripCccdSignature(input.cccd_back_url ?? null),
        avatar: input.avatar_url ?? null,
        isActive: input.is_active ?? true,
      }),
    );
    return this.getAthlete(athlete.id);
  }

  // Sửa VĐV chưa xóa (không đổi CLB), trả VĐV sau khi sửa; body rỗng thì 400, không có thì 404.
  async updateAthlete(id: number, changes: IAthleteChanges): Promise<Athlete> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    // update() không tự lọc dòng đã xóa: điều kiện deletedAt IsNull() đặt ngay trong câu UPDATE.
    const result = await this.athletes.update(
      { id, deletedAt: IsNull() },
      withStoredCccdUrls(changes),
    );
    if (!result.affected) throw new NotFoundException('ATHLETE_NOT_FOUND');
    return this.getAthlete(id);
  }

  // Xóa mềm VĐV; không có thì 404, còn hồ sơ đăng ký giải chưa xóa thì 409 ATHLETE_IN_USE. Khóa dòng VĐV trước khi đếm:
  // đăng ký khóa đọc VĐV nên hai việc không chen nhau.
  async deleteAthlete(id: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const athlete = await manager.findOne(Athlete, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!athlete) throw new NotFoundException('ATHLETE_NOT_FOUND');
      const registrationCount = await manager
        .getRepository(Athlete)
        .createQueryBuilder('athlete')
        .innerJoin('athlete.registrations', 'registration')
        .where('athlete.id = :id', { id })
        .getCount();
      if (registrationCount > 0) throw new ConflictException('ATHLETE_IN_USE');
      await manager.softDelete(Athlete, { id });
    });
  }
}

// Bỏ chữ ký khỏi link ảnh CCCD có trong changes trước khi lưu; trường không gửi thì không thêm key (giữ giá trị cũ).
function withStoredCccdUrls(changes: IAthleteChanges): IAthleteChanges {
  const stored = { ...changes };
  if (changes.cccdFront !== undefined) {
    stored.cccdFront = stripCccdSignature(changes.cccdFront);
  }
  if (changes.cccdBack !== undefined) {
    stored.cccdBack = stripCccdSignature(changes.cccdBack);
  }
  return stored;
}
