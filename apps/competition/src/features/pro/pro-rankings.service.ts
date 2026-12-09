import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  type EntityManager,
  IsNull,
  Not,
  Repository,
} from 'typeorm';
import {
  PRO_RANK_POINTS_SUBMISSION_BONUS,
  PRO_RANK_POINTS_WIN,
} from '../../common/constants';
import { isUniqueViolation } from '../../common/utils';
import type { CreateProRankTableDto } from './dto/create-pro-rank-table.dto';
import { ProBout } from './entities/pro-bout.entity';
import { ProFighter } from './entities/pro-fighter.entity';
import { ProRankRow } from './entities/pro-rank-row.entity';
import { ProRankTable } from './entities/pro-rank-table.entity';
import type { BoutMethod, BoutWinner } from './types/pro.types';

// Một dòng bảng khi tính lại điểm.
export interface IRankRowState {
  id: number;
  fighterId: number | null;
  points: number;
}

// Một trận đã có kết quả khi tính lại điểm.
export interface IDecidedBout {
  id: number;
  redFighterId: number;
  blueFighterId: number;
  winner: BoutWinner;
  method: BoutMethod;
}

// Dòng bảng sau khi tính lại: điểm mới, số bậc đổi, vị trí mới (0 = đầu bảng).
export interface IRankedRow {
  id: number;
  points: number;
  move: number;
  position: number;
}

// Bảng xếp hạng PRO. Sửa bảng (tính lại, đặt điểm, thêm/gỡ dòng) khóa dòng bảng trước để không chen nhau.
@Injectable()
export class ProRankingsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ProRankTable)
    private readonly tables: Repository<ProRankTable>,
  ) {}

  // Trả mọi bảng (cũ trước) kèm các dòng theo thứ tự hiển thị.
  listTables(): Promise<ProRankTable[]> {
    return this.tables.find({
      relations: { rows: true },
      order: { id: 'ASC', rows: { position: 'ASC', id: 'ASC' } },
    });
  }

  // Tạo bảng rỗng, trả id; mã trùng bảng chưa xóa thì 409 RANK_TABLE_CODE_EXISTS.
  async createTable(input: CreateProRankTableDto): Promise<number> {
    try {
      const table = await this.tables.save(
        this.tables.create({ code: input.code, label: input.label }),
      );
      return table.id;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('RANK_TABLE_CODE_EXISTS');
      }
      throw err;
    }
  }

  // Cộng điểm các trận có kết quả chưa tính, sắp lại theo điểm, ghi số bậc đổi. Trả số trận vừa tính. Đọc trận trong
  // transaction và khóa chia sẻ (FOR SHARE) để không chen với lúc sửa kết quả (setBoutResult khóa dòng trận).
  async recalculate(id: number): Promise<{ counted: number }> {
    return this.withLockedTable(id, async (manager) => {
      const table = await manager.findOneOrFail(ProRankTable, {
        where: { id },
        relations: { countedBouts: true },
      });
      const counted = new Set(table.countedBouts.map((bout) => bout.id));
      const decided = (
        await manager.find(ProBout, {
          where: { winner: Not(IsNull()) },
          lock: { mode: 'pessimistic_read' },
        })
      ).filter((bout) => !counted.has(bout.id));
      const rows = await this.loadRows(manager, id);
      const result = recalculateRows(rows, decided.flatMap(toDecided));
      for (const row of result.rows) {
        await manager.update(
          ProRankRow,
          { id: row.id },
          { points: row.points, move: row.move, position: row.position },
        );
      }
      if (result.countedBoutIds.length > 0) {
        await manager
          .createQueryBuilder()
          .relation(ProRankTable, 'countedBouts')
          .of(id)
          .add(result.countedBoutIds);
      }
      await manager.update(ProRankTable, { id }, { rankedAt: new Date() });
      return { counted: result.countedBoutIds.length };
    });
  }

  // Công khai (ghi giờ hiện tại) hoặc gỡ công khai bảng.
  async publish(id: number, published: boolean): Promise<void> {
    const result = await this.tables.update(
      { id, deletedAt: IsNull() },
      { publishedAt: published ? new Date() : null },
    );
    if (!result.affected)
      throw new NotFoundException('PRO_RANK_TABLE_NOT_FOUND');
  }

  // Đặt tay điểm của một dòng (không sắp lại); dòng không thuộc bảng thì 404 PRO_RANK_ROW_NOT_FOUND.
  async setPoints(id: number, rowId: number, points: number): Promise<void> {
    await this.withLockedTable(id, async (manager) => {
      const result = await manager.update(
        ProRankRow,
        { id: rowId, tableId: id, deletedAt: IsNull() },
        { points },
      );
      if (!result.affected)
        throw new NotFoundException('PRO_RANK_ROW_NOT_FOUND');
      await manager.update(ProRankTable, { id }, { rankedAt: new Date() });
    });
  }

  // Thêm võ sĩ vào cuối bảng với 0 điểm; võ sĩ không có thì 404, đã có trong bảng thì 409 ROW_EXISTS.
  async addRow(id: number, fighterId: number): Promise<void> {
    await this.withLockedTable(id, async (manager) => {
      const fighter = await manager.findOneBy(ProFighter, { id: fighterId });
      if (!fighter) throw new NotFoundException('PRO_FIGHTER_NOT_FOUND');
      const rows = await this.loadRows(manager, id);
      if (rows.some((row) => row.fighterId === fighterId)) {
        throw new ConflictException('ROW_EXISTS');
      }
      await manager.save(
        manager.create(ProRankRow, {
          tableId: id,
          fighterId,
          name: fighter.fullName,
          unit: fighter.unit,
          points: 0,
          move: 0,
          position: rows.length,
        }),
      );
    });
  }

  // Gỡ (xóa mềm) một dòng khỏi bảng; dòng không thuộc bảng thì 404.
  async removeRow(id: number, rowId: number): Promise<void> {
    await this.withLockedTable(id, async (manager) => {
      const result = await manager.softDelete(ProRankRow, {
        id: rowId,
        tableId: id,
      });
      if (!result.affected)
        throw new NotFoundException('PRO_RANK_ROW_NOT_FOUND');
    });
  }

  // Chạy `work` trong transaction sau khi khóa dòng bảng; bảng không có thì 404 PRO_RANK_TABLE_NOT_FOUND.
  private withLockedTable<T>(
    id: number,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      const table = await manager.findOne(ProRankTable, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!table) throw new NotFoundException('PRO_RANK_TABLE_NOT_FOUND');
      return work(manager);
    });
  }

  // Các dòng còn sống của bảng theo thứ tự hiển thị.
  private loadRows(manager: EntityManager, tableId: number) {
    return manager.find(ProRankRow, {
      where: { tableId },
      order: { position: 'ASC', id: 'ASC' },
    });
  }
}

// Trận đã có kết quả (winner, method khác null) dưới dạng hàm tính điểm dùng; trận thiếu kết quả bị bỏ.
function toDecided(bout: ProBout): IDecidedBout[] {
  return bout.winner && bout.method
    ? [
        {
          id: bout.id,
          redFighterId: bout.redFighterId,
          blueFighterId: bout.blueFighterId,
          winner: bout.winner,
          method: bout.method,
        },
      ]
    : [];
}

// Tính lại bảng từ các trận chưa tính (`bouts`). Trận hòa và trận không có võ sĩ nào trong bảng bị bỏ (chưa tính, lần
// sau xét lại). Trận có ít nhất một võ sĩ trong bảng được tính: người thắng có dòng thì cộng điểm thắng (+ thưởng khóa
// siết). Sau đó sắp theo điểm giảm dần (bằng điểm giữ thứ tự cũ) và ghi số bậc đổi.
export function recalculateRows(
  rows: readonly IRankRowState[],
  bouts: readonly IDecidedBout[],
): { rows: IRankedRow[]; countedBoutIds: number[] } {
  const points = new Map(rows.map((row) => [row.id, row.points]));
  const countedBoutIds: number[] = [];
  for (const bout of bouts) {
    if (bout.winner === 'DRAW') continue;
    const inTable = rows.some(
      (row) =>
        row.fighterId === bout.redFighterId ||
        row.fighterId === bout.blueFighterId,
    );
    if (!inTable) continue;
    const winnerId =
      bout.winner === 'RED' ? bout.redFighterId : bout.blueFighterId;
    const winnerRow = rows.find((row) => row.fighterId === winnerId);
    if (winnerRow) {
      const bonus =
        bout.method === 'SUBMISSION' ? PRO_RANK_POINTS_SUBMISSION_BONUS : 0;
      points.set(
        winnerRow.id,
        (points.get(winnerRow.id) ?? 0) + PRO_RANK_POINTS_WIN + bonus,
      );
    }
    countedBoutIds.push(bout.id);
  }
  const sorted = rows
    .map((row, before) => ({
      id: row.id,
      before,
      points: points.get(row.id) ?? 0,
    }))
    .sort((a, b) => b.points - a.points);
  return {
    rows: sorted.map((row, position) => ({
      id: row.id,
      points: row.points,
      move: row.before - position,
      position,
    })),
    countedBoutIds,
  };
}
