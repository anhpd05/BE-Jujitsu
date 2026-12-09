import {
  PRO_RANK_POINTS_SUBMISSION_BONUS,
  PRO_RANK_POINTS_WIN,
} from '../../common/constants';
import { recalculateRows } from './pro-rankings.service';

const row = (id: number, fighterId: number | null, points: number) => ({
  id,
  fighterId,
  points,
});

describe('recalculateRows', () => {
  it('cộng điểm người thắng, thưởng khóa siết, sắp lại và ghi số bậc đổi', () => {
    const rows = [row(1, 10, 100), row(2, 20, 90), row(3, null, 50)];
    const result = recalculateRows(rows, [
      {
        id: 7,
        redFighterId: 20,
        blueFighterId: 10,
        winner: 'RED',
        method: 'SUBMISSION',
      },
    ]);
    const gained = PRO_RANK_POINTS_WIN + PRO_RANK_POINTS_SUBMISSION_BONUS;
    expect(result.countedBoutIds).toEqual([7]);
    expect(result.rows).toEqual([
      { id: 2, points: 90 + gained, move: 1, position: 0 },
      { id: 1, points: 100, move: -1, position: 1 },
      { id: 3, points: 50, move: 0, position: 2 },
    ]);
  });

  it('bỏ trận hòa và trận không có võ sĩ nào trong bảng (chưa tính)', () => {
    const result = recalculateRows(
      [row(1, 10, 100)],
      [
        {
          id: 1,
          redFighterId: 10,
          blueFighterId: 20,
          winner: 'DRAW',
          method: 'DRAW',
        },
        {
          id: 2,
          redFighterId: 30,
          blueFighterId: 40,
          winner: 'RED',
          method: 'KO',
        },
      ],
    );
    expect(result.countedBoutIds).toEqual([]);
    expect(result.rows[0].points).toBe(100);
  });

  it('tính trận người thua có trong bảng nhưng không cộng điểm cho ai', () => {
    const result = recalculateRows(
      [row(1, 10, 100)],
      [
        {
          id: 3,
          redFighterId: 99,
          blueFighterId: 10,
          winner: 'RED',
          method: 'DECISION',
        },
      ],
    );
    expect(result.countedBoutIds).toEqual([3]);
    expect(result.rows[0].points).toBe(100);
  });
});
