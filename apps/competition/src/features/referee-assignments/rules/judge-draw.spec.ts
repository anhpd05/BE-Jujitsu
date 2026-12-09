import type { IDrawCandidate } from '../types/referee-assignments.types';
import { DEFAULT_CREW_RULES } from './crew-rules';
import { DrawPoolTooSmallError, drawJudges } from './judge-draw';

// Ứng viên giả: id, đơn vị, tải giám định; mặc định không trung lập.
function candidate(
  refereeId: number,
  unitId: number | null,
  judgeLoad = 0,
  isNeutral = false,
): IDrawCandidate {
  return { refereeId, unitId, isNeutral, judgeLoad };
}

const baseInput = {
  sequence: [{ matchId: 1, members: [] }],
  targetIndex: 0,
  refereeId: null,
  athleteUnitIds: [] as number[],
  rules: DEFAULT_CREW_RULES,
  randomIndex: () => 0,
};

describe('drawJudges', () => {
  it('ít hơn 3 ứng viên → DrawPoolTooSmallError', () => {
    expect(() =>
      drawJudges({ ...baseInput, candidates: [candidate(1, 1), candidate(2, 2)] }),
    ).toThrow(DrawPoolTooSmallError);
  });

  it('bốc ra đúng 3 người khác nhau', () => {
    const drawn = drawJudges({
      ...baseInput,
      candidates: [1, 2, 3, 4, 5].map((id) => candidate(id, 10 + id)),
    });
    expect(new Set(drawn.judges).size).toBe(3);
  });

  it('tránh người cùng đơn vị với VĐV khi còn đủ người khác đơn vị', () => {
    const drawn = drawJudges({
      ...baseInput,
      athleteUnitIds: [11],
      candidates: [candidate(1, 11), candidate(2, 12), candidate(3, 13), candidate(4, 14)],
    });
    expect(drawn.judges).not.toContain(1);
    expect(drawn.chances.get(1)).toBe(0);
  });

  it('ưu tiên người làm giám định ít nhất', () => {
    const drawn = drawJudges({
      ...baseInput,
      candidates: [
        candidate(1, 11, 5),
        candidate(2, 12, 0),
        candidate(3, 13, 0),
        candidate(4, 14, 0),
      ],
    });
    expect([...drawn.judges].sort()).toEqual([2, 3, 4]);
  });

  it('trọng tài trung lập không bị tính cùng đơn vị', () => {
    const drawn = drawJudges({
      ...baseInput,
      athleteUnitIds: [11],
      candidates: [candidate(1, 11, 0, true), candidate(2, 12), candidate(3, 13)],
    });
    expect([...drawn.judges].sort()).toEqual([1, 2, 3]);
  });

  it('tỉ lệ của người chắc chắn trúng là 1, người không bao giờ trúng là 0', () => {
    const drawn = drawJudges({
      ...baseInput,
      athleteUnitIds: [14],
      candidates: [candidate(1, 11), candidate(2, 12), candidate(3, 13), candidate(4, 14)],
    });
    expect(drawn.chances.get(1)).toBe(1);
    expect(drawn.chances.get(4)).toBe(0);
  });

  it('randomIndex quyết định cách xếp được chọn trong các cách đồng hạng', () => {
    const candidates = [1, 2, 3].map((id) => candidate(id, 10 + id));
    const first = drawJudges({ ...baseInput, candidates, randomIndex: () => 0 });
    const last = drawJudges({ ...baseInput, candidates, randomIndex: (bound) => bound - 1 });
    expect(first.judges).not.toEqual(last.judges);
  });
});
