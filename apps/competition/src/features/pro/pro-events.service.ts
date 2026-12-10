import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  type EntityManager,
  In,
  IsNull,
  Not,
  Repository,
} from 'typeorm';
import { fromVnLocal } from '../../common/utils';
import type { AddProBoutDto } from './dto/add-pro-bout.dto';
import type { SaveProEventDto } from './dto/save-pro-event.dto';
import type { SetProBoutResultDto } from './dto/set-pro-bout-result.dto';
import { ProBout } from './entities/pro-bout.entity';
import { ProEvent } from './entities/pro-event.entity';
import { ProFighter } from './entities/pro-fighter.entity';
import { ProLeague } from './entities/pro-league.entity';
import { ProRankTable } from './entities/pro-rank-table.entity';

// Một trận trên thẻ đấu khi sắp thứ tự: chỉ cần id và cờ main event.
export interface ICardSlot {
  id: number;
  isMainEvent: boolean;
}

// Event PRO và thẻ đấu. Mọi thao tác sửa thẻ khóa dòng event trước (pessimistic_write) để hai người sửa cùng lúc không
// làm lệch card_order.
@Injectable()
export class ProEventsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ProEvent) private readonly events: Repository<ProEvent>,
    @InjectRepository(ProLeague)
    private readonly leagues: Repository<ProLeague>,
  ) {}

  // Trả mọi event (bắt đầu muộn nhất trước) kèm league và thẻ đấu theo thứ tự, mỗi trận kèm hai võ sĩ.
  listEvents(): Promise<ProEvent[]> {
    return this.events.find({
      relations: {
        league: true,
        bouts: { redFighter: true, blueFighter: true },
      },
      order: { startAt: 'DESC', id: 'DESC', bouts: { cardOrder: 'ASC' } },
    });
  }

  // Thêm event (thẻ đấu rỗng); league không có thì 404 PRO_LEAGUE_NOT_FOUND. Trả id.
  async createEvent(input: SaveProEventDto): Promise<number> {
    await this.mustHaveLeague(input.league_id);
    const event = await this.events.save(
      this.events.create(toEventColumns(input)),
    );
    return event.id;
  }

  // Sửa đủ trường của event; không có thì 404 PRO_EVENT_NOT_FOUND.
  async updateEvent(id: number, input: SaveProEventDto): Promise<void> {
    await this.mustHaveLeague(input.league_id);
    const result = await this.events.update(
      { id, deletedAt: IsNull() },
      toEventColumns(input),
    );
    if (!result.affected) throw new NotFoundException('PRO_EVENT_NOT_FOUND');
  }

  // Xóa mềm event cùng thẻ đấu; đã có trận có kết quả thì 409 EVENT_HAS_RESULTS (đặt trạng thái ENDED thay vì xóa).
  async deleteEvent(id: number): Promise<void> {
    await this.withLockedEvent(id, async (manager) => {
      const decided = await manager.exists(ProBout, {
        where: { eventId: id, winner: Not(IsNull()) },
      });
      if (decided) throw new ConflictException('EVENT_HAS_RESULTS');
      await manager.softDelete(ProBout, { eventId: id });
      await manager.softDelete(ProEvent, { id });
    });
  }

  // Thêm trận vào thẻ đấu. Event ENDED → 409 EVENT_ENDED; cùng một võ sĩ hai góc → 400 SAME_FIGHTER; võ sĩ không có
  // → 404; võ sĩ đã có trận trong event → 409 FIGHTER_ALREADY_ON_CARD.
  async addBout(eventId: number, input: AddProBoutDto): Promise<void> {
    if (input.red_fighter_id === input.blue_fighter_id) {
      throw new BadRequestException('SAME_FIGHTER');
    }
    await this.withLockedEvent(eventId, async (manager, event) => {
      if (event.status === 'ENDED') throw new ConflictException('EVENT_ENDED');
      const ids = [input.red_fighter_id, input.blue_fighter_id];
      const found = await manager.countBy(ProFighter, { id: In(ids) });
      if (found !== ids.length) {
        throw new NotFoundException('PRO_FIGHTER_NOT_FOUND');
      }
      const card = await this.loadCard(manager, eventId);
      const busy = card.some((b) =>
        ids.some((id) => id === b.redFighterId || id === b.blueFighterId),
      );
      if (busy) throw new ConflictException('FIGHTER_ALREADY_ON_CARD');
      const added = await manager.save(
        manager.create(ProBout, {
          eventId,
          redFighterId: input.red_fighter_id,
          blueFighterId: input.blue_fighter_id,
          cardOrder: card.length + 1,
          isMainEvent: false,
          winner: null,
          method: null,
        }),
      );
      await this.writeCard(
        manager,
        cardAfterAdd(card, added.id, input.main_event),
      );
    });
  }

  // Gỡ trận khỏi thẻ đấu rồi đánh lại thứ tự; đã có kết quả thì 409 BOUT_HAS_RESULT.
  async deleteBout(eventId: number, boutId: number): Promise<void> {
    await this.withLockedEvent(eventId, async (manager) => {
      const card = await this.loadCard(manager, eventId);
      const bout = card.find((b) => b.id === boutId);
      if (!bout) throw new NotFoundException('PRO_BOUT_NOT_FOUND');
      if (bout.winner) throw new ConflictException('BOUT_HAS_RESULT');
      await manager.softDelete(ProBout, { id: boutId });
      await this.writeCard(
        manager,
        card.filter((b) => b.id !== boutId),
      );
    });
  }

  // Đổi chỗ trận với trận kề trên (-1) hoặc kề dưới (1); đã ở đầu/cuối thì không làm gì.
  async moveBout(eventId: number, boutId: number, dir: -1 | 1): Promise<void> {
    await this.withLockedEvent(eventId, async (manager) => {
      const card = await this.loadCard(manager, eventId);
      if (!card.some((b) => b.id === boutId)) {
        throw new NotFoundException('PRO_BOUT_NOT_FOUND');
      }
      const moved = cardAfterMove(card, boutId, dir);
      if (moved) await this.writeCard(manager, moved);
    });
  }

  // Ghi hoặc xóa kết quả trận. Hòa phải đi với hình thức DRAW (400 DRAW_MISMATCH); chỉ một trong hai là null thì 400
  // RESULT_INCOMPLETE; sửa hoặc xóa kết quả đã được tính vào bảng xếp hạng thì 409 RESULT_COUNTED (gửi lại đúng
  // kết quả cũ vẫn được), vì "Tính lại điểm" bỏ qua trận đã tính nên điểm cũ sẽ không được trừ.
  async setBoutResult(
    eventId: number,
    boutId: number,
    input: SetProBoutResultDto,
  ): Promise<void> {
    if ((input.winner === null) !== (input.method === null)) {
      throw new BadRequestException('RESULT_INCOMPLETE');
    }
    if (
      input.winner &&
      (input.winner === 'DRAW') !== (input.method === 'DRAW')
    ) {
      throw new BadRequestException('DRAW_MISMATCH');
    }
    await this.withLockedEvent(eventId, async (manager) => {
      const bout = await manager.findOne(ProBout, {
        where: { id: boutId, eventId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!bout) throw new NotFoundException('PRO_BOUT_NOT_FOUND');
      if (resultChanged(bout, input)) {
        const counted = await manager
          .createQueryBuilder(ProRankTable, 'rank_table')
          .innerJoin('rank_table.countedBouts', 'bout', 'bout.id = :boutId', {
            boutId,
          })
          .getCount();
        if (counted > 0) throw new ConflictException('RESULT_COUNTED');
      }
      await manager.update(
        ProBout,
        { id: boutId },
        { winner: input.winner, method: input.method },
      );
    });
  }

  // League không có (hoặc đã xóa) thì 404 PRO_LEAGUE_NOT_FOUND.
  private async mustHaveLeague(id: number): Promise<void> {
    if (!(await this.leagues.existsBy({ id }))) {
      throw new NotFoundException('PRO_LEAGUE_NOT_FOUND');
    }
  }

  // Chạy `work` trong transaction sau khi khóa dòng event; event không có thì 404 PRO_EVENT_NOT_FOUND.
  private withLockedEvent(
    id: number,
    work: (manager: EntityManager, event: ProEvent) => Promise<void>,
  ): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const event = await manager.findOne(ProEvent, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!event) throw new NotFoundException('PRO_EVENT_NOT_FOUND');
      await work(manager, event);
    });
  }

  // Thẻ đấu hiện tại của event theo thứ tự.
  private loadCard(manager: EntityManager, eventId: number) {
    return manager.find(ProBout, {
      where: { eventId },
      order: { cardOrder: 'ASC', id: 'ASC' },
    });
  }

  // Ghi thứ tự 1..n và cờ main event theo `card`.
  private async writeCard(
    manager: EntityManager,
    card: readonly ICardSlot[],
  ): Promise<void> {
    for (const [index, slot] of card.entries()) {
      await manager.update(
        ProBout,
        { id: slot.id },
        { cardOrder: index + 1, isMainEvent: slot.isMainEvent },
      );
    }
  }
}

// Đổi body sang cột entity; giờ bắt đầu là giờ VN không múi giờ.
function toEventColumns(input: SaveProEventDto) {
  return {
    name: input.name,
    leagueId: input.league_id,
    startAt: fromVnLocal(input.start),
    venue: input.venue,
    status: input.status,
    ...(input.poster_url !== undefined && { posterUrl: input.poster_url }),
  };
}

// Thẻ đấu sau khi thêm trận `addedId` (đang nằm cuối `card` hoặc chưa có trong `card`). Main event mới đứng cuối và
// main event cũ thành trận thường giữ chỗ; trận thường chen ngay trước main event (main event luôn khép thẻ).
export function cardAfterAdd(
  card: readonly ICardSlot[],
  addedId: number,
  mainEvent: boolean,
): ICardSlot[] {
  const others = card
    .filter((slot) => slot.id !== addedId)
    .map((slot) => ({
      id: slot.id,
      isMainEvent: mainEvent ? false : slot.isMainEvent,
    }));
  const added = { id: addedId, isMainEvent: mainEvent };
  const mainIndex = others.findIndex((slot) => slot.isMainEvent);
  if (mainEvent || mainIndex < 0) return [...others, added];
  return [...others.slice(0, mainIndex), added, ...others.slice(mainIndex)];
}

// Thẻ đấu sau khi đổi chỗ trận `boutId` với trận kề theo `dir`; null khi trận đã ở đầu/cuối hoặc không có.
export function cardAfterMove(
  card: readonly ICardSlot[],
  boutId: number,
  dir: -1 | 1,
): ICardSlot[] | null {
  const from = card.findIndex((slot) => slot.id === boutId);
  const to = from + dir;
  if (from < 0 || to < 0 || to >= card.length) return null;
  const next = card.map((slot) => ({
    id: slot.id,
    isMainEvent: slot.isMainEvent,
  }));
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

// Kết quả gửi lên khác kết quả đang lưu (người thắng hoặc hình thức).
export function resultChanged(
  bout: Pick<ProBout, 'winner' | 'method'>,
  input: Pick<SetProBoutResultDto, 'winner' | 'method'>,
): boolean {
  return bout.winner !== input.winner || bout.method !== input.method;
}
