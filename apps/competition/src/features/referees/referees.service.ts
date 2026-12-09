import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Club } from '../clubs/entities/club.entity';
import { EventReferee } from '../event-referees/entities/event-referee.entity';
import type { CreateRefereeDto } from './dto/create-referee.dto';
import { Referee } from './entities/referee.entity';
import type { IRefereeChanges } from './types/referees.types';

// Hồ sơ gốc trọng tài do BTC quản lý. Xóa là xóa mềm: find/findOne tự bỏ hồ sơ đã xóa; update() thì phải tự lọc deletedAt.
@Injectable()
export class RefereesService {
  constructor(
    @InjectRepository(Referee) private readonly referees: Repository<Referee>,
    @InjectRepository(Club) private readonly clubs: Repository<Club>,
    @InjectRepository(EventReferee)
    private readonly eventReferees: Repository<EventReferee>,
  ) {}

  // Trả mọi hồ sơ chưa xóa theo tên A→Z, kèm CLB hiện tại.
  listReferees(): Promise<Referee[]> {
    return this.referees.find({
      relations: { club: true },
      order: { fullName: 'ASC', id: 'ASC' },
    });
  }

  // Trả một hồ sơ kèm CLB; không có thì 404 REFEREE_NOT_FOUND.
  async getReferee(id: number): Promise<Referee> {
    const referee = await this.referees.findOne({
      where: { id },
      relations: { club: true },
    });
    if (!referee) throw new NotFoundException('REFEREE_NOT_FOUND');
    return referee;
  }

  // Thêm hồ sơ, trả hồ sơ vừa tạo; CLB không có hoặc đã xóa thì 404 CLUB_NOT_FOUND.
  async createReferee(input: CreateRefereeDto): Promise<Referee> {
    if (input.club_id != null) await this.assertClubExists(input.club_id);
    const saved = await this.referees.save(
      this.referees.create({
        fullName: input.name,
        level: input.level ?? '',
        nationality: input.nationality ?? '',
        birthYear: input.birth_year ?? null,
        clubId: input.club_id ?? null,
      }),
    );
    return this.getReferee(saved.id);
  }

  // Sửa hồ sơ chưa xóa, trả hồ sơ sau khi sửa; body rỗng thì 400, không có thì 404, CLB không có thì 404 CLUB_NOT_FOUND.
  async updateReferee(id: number, changes: IRefereeChanges): Promise<Referee> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    if (changes.clubId != null) await this.assertClubExists(changes.clubId);
    // update() không tự lọc dòng đã xóa: điều kiện deletedAt IsNull() đặt ngay trong câu UPDATE.
    const result = await this.referees.update(
      { id, deletedAt: IsNull() },
      changes,
    );
    if (!result.affected) throw new NotFoundException('REFEREE_NOT_FOUND');
    return this.getReferee(id);
  }

  // Xóa mềm hồ sơ; không có thì 404, đang nằm trong giải chưa kết thúc thì 409 REFEREE_IN_USE.
  async deleteReferee(id: number): Promise<void> {
    await this.getReferee(id);
    // Khóa ngoại không chặn được xóa mềm nên service tự đếm.
    const inUse = await this.eventReferees
      .createQueryBuilder('er')
      .innerJoin('er.event', 'event')
      .where('er.referee_id = :id', { id })
      .andWhere("event.status <> 'ENDED'")
      .getExists();
    if (inUse) throw new ConflictException('REFEREE_IN_USE');
    await this.referees.softDelete({ id });
  }

  // Kiểm CLB tồn tại và chưa xóa; không có thì 404 CLUB_NOT_FOUND.
  private async assertClubExists(clubId: number): Promise<void> {
    if (!(await this.clubs.existsBy({ id: clubId }))) {
      throw new NotFoundException('CLUB_NOT_FOUND');
    }
  }
}
