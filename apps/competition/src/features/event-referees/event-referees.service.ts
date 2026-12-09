import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { isUniqueViolation } from '../../common/utils';
import { Club } from '../clubs/entities/club.entity';
import { Event } from '../events/entities/event.entity';
import { MatchSeat } from '../referee-assignments/entities/match-seat.entity';
import { Referee } from '../referees/entities/referee.entity';
import { EventReferee } from './entities/event-referee.entity';
import type {
  EventRefereeAddError,
  IAddRefereesResult,
  IEventRefereeChanges,
  IEventRefereePick,
} from './types/event-referees.types';

// Một trọng tài của giải kèm màu đơn vị lúc chụp để CMS vẽ thanh màu.
export type IEventRefereeView = EventReferee & { clubColor: string | null };

// Một hồ sơ hệ thống kèm cờ "đã có trong giải này" cho màn chọn trọng tài.
export interface IRefereeCandidate {
  referee: Referee;
  inEvent: boolean;
}

// Trọng tài của từng giải. Xóa là xóa mềm: find/findOne tự bỏ dòng đã xóa; update() thì phải tự lọc deletedAt.
@Injectable()
export class EventRefereesService {
  constructor(
    @InjectRepository(EventReferee)
    private readonly eventReferees: Repository<EventReferee>,
    @InjectRepository(Referee) private readonly referees: Repository<Referee>,
    @InjectRepository(Event) private readonly events: Repository<Event>,
    @InjectRepository(Club) private readonly clubs: Repository<Club>,
    private readonly dataSource: DataSource,
  ) {}

  // Trả trọng tài của giải (thêm trước hiện trước), kèm hồ sơ gốc để so đơn vị hiện tại; giải không có thì 404.
  async listEventReferees(eventId: number): Promise<IEventRefereeView[]> {
    await this.assertEventExists(eventId);
    const rows = await this.eventReferees.find({
      where: { eventId },
      relations: { referee: { club: true } },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return this.withClubColors(rows);
  }

  // Trả toàn bộ hồ sơ hệ thống, mỗi hồ sơ kèm cờ đã có trong giải này; giải không có thì 404.
  async listCandidates(eventId: number): Promise<IRefereeCandidate[]> {
    await this.assertEventExists(eventId);
    const [profiles, inEvent] = await Promise.all([
      this.referees.find({
        relations: { club: true },
        order: { fullName: 'ASC', id: 'ASC' },
      }),
      this.eventReferees.find({
        where: { eventId },
        select: { refereeId: true },
      }),
    ]);
    const inEventIds = new Set(inEvent.map((row) => row.refereeId));
    return profiles.map((referee) => ({
      referee,
      inEvent: inEventIds.has(referee.id),
    }));
  }

  // Thêm từng hồ sơ vào giải (chụp hồ sơ ngay lúc này). Hồ sơ lỗi không chặn hồ sơ khác: trả danh sách đã thêm và
  // danh sách không thêm được kèm mã lỗi. Giải không có thì 404 EVENT_NOT_FOUND.
  async addReferees(
    eventId: number,
    picks: IEventRefereePick[],
  ): Promise<IAddRefereesResult> {
    await this.assertEventExists(eventId);
    const result: IAddRefereesResult = { added: [], failed: [] };
    // Thêm lần lượt, không song song: hai pick trùng hồ sơ trong cùng request phải ra lỗi ALREADY_IN_EVENT ở pick sau.
    for (const pick of picks) {
      const outcome = await this.addOneReferee(eventId, pick);
      if (typeof outcome === 'string') {
        const profile = await this.referees.findOneBy({ id: pick.refereeId });
        result.failed.push({
          refereeId: pick.refereeId,
          name: profile?.fullName ?? '',
          error: outcome,
        });
      } else {
        result.added.push(outcome);
      }
    }
    return result;
  }

  // Sửa bản chụp trọng tài của giải (không đụng hồ sơ gốc), trả bản sau khi sửa; body rỗng thì 400, không có thì 404,
  // CLB không có thì 404 CLUB_NOT_FOUND.
  async updateEventReferee(
    id: number,
    changes: IEventRefereeChanges,
  ): Promise<IEventRefereeView> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    const { clubId, ...rest } = changes;
    const columns: Partial<EventReferee> = { ...rest };
    if (clubId !== undefined) {
      if (clubId === null) {
        Object.assign(columns, clubSnapshot(null));
      } else {
        const club = await this.clubs.findOneBy({ id: clubId });
        if (!club) throw new NotFoundException('CLUB_NOT_FOUND');
        Object.assign(columns, clubSnapshot(club));
      }
    }
    // update() không tự lọc dòng đã xóa: điều kiện deletedAt IsNull() đặt ngay trong câu UPDATE.
    const result = await this.eventReferees.update(
      { id, deletedAt: IsNull() },
      columns,
    );
    if (!result.affected)
      throw new NotFoundException('EVENT_REFEREE_NOT_FOUND');
    return this.getEventReferee(id);
  }

  // Lấy đơn vị hiện tại của hồ sơ gốc vào bản chụp (xử lý cảnh báo đơn vị đã đổi); hồ sơ gốc không còn đơn vị thì bản chụp
  // cũng thành không đơn vị. Không có trọng tài thì 404 EVENT_REFEREE_NOT_FOUND.
  async acceptClubChange(id: number): Promise<IEventRefereeView> {
    const eventReferee = await this.eventReferees.findOne({
      where: { id },
      relations: { referee: { club: true } },
    });
    if (!eventReferee) throw new NotFoundException('EVENT_REFEREE_NOT_FOUND');
    await this.eventReferees.update(
      { id, deletedAt: IsNull() },
      clubSnapshot(eventReferee.referee?.club ?? null),
    );
    return this.getEventReferee(id);
  }

  // Gỡ trọng tài khỏi giải (xóa mềm). Không có thì 404 EVENT_REFEREE_NOT_FOUND; người còn giữ ghế ở một trận (kể cả
  // trận đã đấu, để giữ lịch sử) thì 409 EVENT_REFEREE_HAS_ASSIGNMENTS.
  async removeEventReferee(id: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      if (!(await manager.existsBy(EventReferee, { id }))) {
        throw new NotFoundException('EVENT_REFEREE_NOT_FOUND');
      }
      if (await manager.existsBy(MatchSeat, { eventRefereeId: id })) {
        throw new ConflictException('EVENT_REFEREE_HAS_ASSIGNMENTS');
      }
      await manager.softDelete(EventReferee, { id });
    });
  }

  // Gắn màu đơn vị lúc chụp (từ bảng CLB, kể cả CLB đã xóa mềm) vào các dòng trọng tài để response vẽ thanh màu.
  private async withClubColors(
    rows: EventReferee[],
  ): Promise<IEventRefereeView[]> {
    const clubIds = [
      ...new Set(
        rows.flatMap((row) => (row.clubId === null ? [] : [row.clubId])),
      ),
    ];
    const clubs = clubIds.length
      ? await this.clubs.find({ where: { id: In(clubIds) }, withDeleted: true })
      : [];
    const colorByClub = new Map(clubs.map((club) => [club.id, club.color]));
    return rows.map((row) =>
      Object.assign(row, {
        clubColor: row.clubId === null ? null : (colorByClub.get(row.clubId) ?? null),
      }),
    );
  }

  // Trả một trọng tài của giải kèm hồ sơ gốc và màu đơn vị; không có thì 404 EVENT_REFEREE_NOT_FOUND.
  private async getEventReferee(id: number): Promise<IEventRefereeView> {
    const row = await this.eventReferees.findOne({
      where: { id },
      relations: { referee: { club: true } },
    });
    if (!row) throw new NotFoundException('EVENT_REFEREE_NOT_FOUND');
    const [view] = await this.withClubColors([row]);
    return view;
  }

  // Thêm một hồ sơ vào giải: trả { id, name } khi thêm được, hoặc mã lỗi vì sao không thêm.
  private async addOneReferee(
    eventId: number,
    pick: IEventRefereePick,
  ): Promise<{ id: number; name: string } | EventRefereeAddError> {
    const profile = await this.referees.findOne({
      where: { id: pick.refereeId },
      relations: { club: true },
    });
    if (!profile) return 'REFEREE_NOT_FOUND';
    if (await this.isInEvent(eventId, profile.id)) {
      return 'REFEREE_ALREADY_IN_EVENT';
    }
    try {
      const saved = await this.eventReferees.save(
        this.eventReferees.create({
          eventId,
          refereeId: profile.id,
          fullName: profile.fullName,
          level: profile.level,
          nationality: profile.nationality,
          birthYear: profile.birthYear,
          ...clubSnapshot(profile.club ?? null),
          capturedAt: new Date(),
          isNeutral: pick.isNeutral,
          note: pick.note,
        }),
      );
      return { id: saved.id, name: saved.fullName };
    } catch (err) {
      // Hai request cùng lúc thêm một hồ sơ: unique index chặn bản thứ hai, báo như đã có trong giải.
      if (isUniqueViolation(err)) return 'REFEREE_ALREADY_IN_EVENT';
      throw err;
    }
  }

  // Hồ sơ đã nằm trong giải này chưa.
  private isInEvent(eventId: number, refereeId: number): Promise<boolean> {
    return this.eventReferees.existsBy({ eventId, refereeId });
  }

  // Kiểm giải tồn tại và chưa xóa; không có thì 404 EVENT_NOT_FOUND.
  private async assertEventExists(eventId: number): Promise<void> {
    if (!(await this.events.existsBy({ id: eventId }))) {
      throw new NotFoundException('EVENT_NOT_FOUND');
    }
  }
}

// Các cột đơn vị của bản chụp lấy từ một CLB; null (chưa có đơn vị) thì id null, tên rỗng.
function clubSnapshot(club: Club | null) {
  return {
    clubId: club ? club.id : null,
    clubName: club ? club.name : '',
    clubShortName: club ? club.shortName : '',
  };
}
