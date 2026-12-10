import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Not, Repository } from 'typeorm';
import type { SaveProFighterDto } from './dto/save-pro-fighter.dto';
import { ProBout } from './entities/pro-bout.entity';
import { ProFighter } from './entities/pro-fighter.entity';
import { ProRankRow } from './entities/pro-rank-row.entity';
import type { IFighterRecord, IProFighterWithRecord } from './types/pro.types';

// Võ sĩ PRO. Thành tích không lưu tổng: tính mỗi lần đọc từ base_* + các trận đã có kết quả, nên ghi/xóa kết quả trên
// thẻ đấu tự đổi thành tích.
@Injectable()
export class ProFightersService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ProFighter)
    private readonly fighters: Repository<ProFighter>,
    @InjectRepository(ProBout) private readonly bouts: Repository<ProBout>,
  ) {}

  // Trả mọi võ sĩ (cũ trước) kèm thành tích tổng.
  async listFighters(): Promise<IProFighterWithRecord[]> {
    const [fighters, decided] = await Promise.all([
      this.fighters.find({ order: { id: 'ASC' } }),
      this.decidedBouts(),
    ]);
    return fighters.map((fighter) => ({
      fighter,
      record: addRecords(baseRecord(fighter), cardRecord(fighter.id, decided)),
    }));
  }

  // Thêm võ sĩ; thành tích nhập vào là thành tích gốc (chưa có trận nào trên thẻ). Trả id.
  async createFighter(input: SaveProFighterDto): Promise<number> {
    const fighter = await this.fighters.save(
      this.fighters.create({
        ...toFighterColumns(input),
        baseWin: input.win,
        baseLoss: input.loss,
        baseDraw: input.draw,
      }),
    );
    return fighter.id;
  }

  // Sửa võ sĩ. Form gửi thành tích TỔNG: trừ phần đến từ thẻ đấu rồi lưu phần còn lại làm gốc; gốc âm thì 400
  // RECORD_BELOW_CARD. Không có thì 404 PRO_FIGHTER_NOT_FOUND.
  async updateFighter(id: number, input: SaveProFighterDto): Promise<void> {
    if (!(await this.fighters.existsBy({ id }))) {
      throw new NotFoundException('PRO_FIGHTER_NOT_FOUND');
    }
    const base = baseFromTotal(
      { win: input.win, loss: input.loss, draw: input.draw },
      cardRecord(id, await this.decidedBouts()),
    );
    if (!base) throw new BadRequestException('RECORD_BELOW_CARD');
    await this.fighters.update(
      { id, deletedAt: IsNull() },
      {
        ...toFighterColumns(input),
        baseWin: base.win,
        baseLoss: base.loss,
        baseDraw: base.draw,
      },
    );
  }

  // Xóa mềm võ sĩ; đang có trên thẻ đấu thì 409 FIGHTER_IN_USE. Dòng xếp hạng của võ sĩ giữ tên, bỏ liên kết.
  async deleteFighter(id: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const fighter = await manager.findOne(ProFighter, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!fighter) throw new NotFoundException('PRO_FIGHTER_NOT_FOUND');
      const onCard = await manager.exists(ProBout, {
        where: [{ redFighterId: id }, { blueFighterId: id }],
      });
      if (onCard) throw new ConflictException('FIGHTER_IN_USE');
      await manager.update(
        ProRankRow,
        { fighterId: id, deletedAt: IsNull() },
        { fighterId: null },
      );
      await manager.softDelete(ProFighter, { id });
    });
  }

  // Các trận đã có kết quả (chưa xóa), đủ để tính thành tích.
  private decidedBouts() {
    return this.bouts.find({
      where: { winner: Not(IsNull()) },
      select: {
        id: true,
        redFighterId: true,
        blueFighterId: true,
        winner: true,
      },
    });
  }
}

// Đổi body sang cột entity (trừ thành tích, service tự tính gốc).
function toFighterColumns(input: SaveProFighterDto) {
  return {
    fullName: input.full_name,
    nickname: input.nickname || null,
    division: input.division,
    unit: input.unit,
    corner: input.corner,
    rank: input.rank,
    isActive: input.is_active,
    ...(input.photo_url !== undefined && { photoUrl: input.photo_url }),
  };
}

// Thành tích gốc lưu trong hồ sơ.
export function baseRecord(fighter: ProFighter): IFighterRecord {
  return {
    win: fighter.baseWin,
    loss: fighter.baseLoss,
    draw: fighter.baseDraw,
  };
}

// Cộng hai thành tích.
export function addRecords(
  a: IFighterRecord,
  b: IFighterRecord,
): IFighterRecord {
  return { win: a.win + b.win, loss: a.loss + b.loss, draw: a.draw + b.draw };
}

// Thành tích của một võ sĩ tính từ các trận đã có kết quả trên thẻ đấu; trận không có võ sĩ này bị bỏ qua.
export function cardRecord(
  fighterId: number,
  bouts: readonly Pick<ProBout, 'redFighterId' | 'blueFighterId' | 'winner'>[],
): IFighterRecord {
  const record = { win: 0, loss: 0, draw: 0 };
  for (const bout of bouts) {
    const isRed = bout.redFighterId === fighterId;
    if (!bout.winner || (!isRed && bout.blueFighterId !== fighterId)) continue;
    if (bout.winner === 'DRAW') record.draw++;
    else if ((bout.winner === 'RED') === isRed) record.win++;
    else record.loss++;
  }
  return record;
}

// Thành tích gốc khi người dùng nhập thành tích tổng; null khi tổng nhỏ hơn số trận đã ghi trên thẻ đấu.
export function baseFromTotal(
  total: IFighterRecord,
  card: IFighterRecord,
): IFighterRecord | null {
  const base = {
    win: total.win - card.win,
    loss: total.loss - card.loss,
    draw: total.draw - card.draw,
  };
  return base.win < 0 || base.loss < 0 || base.draw < 0 ? null : base;
}
