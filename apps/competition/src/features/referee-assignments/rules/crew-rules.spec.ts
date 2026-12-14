import type { ICrewMatch, SeatRole } from '../types/referee-assignments.types';
import {
  DEFAULT_CREW_RULES,
  findCrewViolations,
  getMatchPenalty,
  getWindowSpan,
} from './crew-rules';

// Dựng một trận từ danh sách [người, ô] theo thứ tự J1, J2, J3, REF.
function match(matchId: number, people: number[]): ICrewMatch {
  const seats: SeatRole[] = ['J1', 'J2', 'J3', 'REF'];
  return {
    matchId,
    members: people.map((refereeId, index) => ({
      refereeId,
      seat: seats[index],
    })),
  };
}

describe('getWindowSpan', () => {
  it('lấy ngưỡng lớn nhất khác null; cả hai null thì 0', () => {
    expect(getWindowSpan(DEFAULT_CREW_RULES)).toBe(2);
    expect(getWindowSpan({ maxRunFullCrew: 3, maxRunNearCrew: null })).toBe(3);
    expect(getWindowSpan({ maxRunFullCrew: null, maxRunNearCrew: null })).toBe(0);
  });
});

describe('findCrewViolations', () => {
  it('các tổ khác nhau hoàn toàn thì không vi phạm', () => {
    const sequence = [match(1, [1, 2, 3, 4]), match(2, [5, 6, 7, 8])];
    expect(findCrewViolations(sequence, DEFAULT_CREW_RULES)).toEqual([]);
  });

  it('cả tổ 4 người đứng liền 2 trận (ngưỡng 1) → CREW_FULL_REPEAT', () => {
    const sequence = [match(1, [1, 2, 3, 4]), match(2, [1, 2, 3, 4])];
    const violations = findCrewViolations(sequence, DEFAULT_CREW_RULES);
    expect(violations.map((item) => item.code)).toContain('CREW_FULL_REPEAT');
    const full = violations.find((item) => item.code === 'CREW_FULL_REPEAT');
    expect(full).toMatchObject({ matchIds: [1, 2], runLength: 2, limit: 1 });
  });

  it('cùng một cặp đứng chung 3 trận liền (ngưỡng 2) → CREW_NEAR_REPEAT', () => {
    const sequence = [
      match(1, [1, 2, 3, 4]),
      match(2, [1, 2, 5, 6]),
      match(3, [1, 2, 7, 8]),
    ];
    const near = findCrewViolations(sequence, DEFAULT_CREW_RULES).find(
      (item) => item.code === 'CREW_NEAR_REPEAT',
    );
    expect(near).toMatchObject({ matchIds: [1, 2, 3], runLength: 3, limit: 2 });
    expect(near?.refereeIds).toEqual([1, 2]);
  });

  it('cùng cặp chỉ đứng chung 2 trận (không quá ngưỡng 2) thì không vi phạm nhóm', () => {
    const sequence = [match(1, [1, 2, 3, 4]), match(2, [1, 2, 5, 6])];
    const codes = findCrewViolations(sequence, DEFAULT_CREW_RULES).map(
      (item) => item.code,
    );
    expect(codes).not.toContain('CREW_NEAR_REPEAT');
  });

  it('ngồi lại đúng ô cũ trong chuỗi đang mở → CREW_SEAT_REPEAT', () => {
    // 1 và 2 cùng ngồi J1, J2 ở cả hai trận.
    const sequence = [match(1, [1, 2, 3, 4]), match(2, [1, 2, 5, 6])];
    const seat = findCrewViolations(sequence, DEFAULT_CREW_RULES).filter(
      (item) => item.code === 'CREW_SEAT_REPEAT',
    );
    expect(seat.map((item) => item.refereeIds[0]).sort()).toEqual([1, 2]);
  });

  it('đổi ô thì không tính ngồi lại', () => {
    const sequence = [match(1, [1, 2, 3, 4]), match(2, [2, 1, 5, 6])];
    const seat = findCrewViolations(sequence, DEFAULT_CREW_RULES).filter(
      (item) => item.code === 'CREW_SEAT_REPEAT',
    );
    expect(seat).toEqual([]);
  });

  it('tắt cả hai luật (null) thì không bao giờ vi phạm', () => {
    const sequence = [match(1, [1, 2, 3, 4]), match(2, [1, 2, 3, 4])];
    expect(
      findCrewViolations(sequence, { maxRunFullCrew: null, maxRunNearCrew: null }),
    ).toEqual([]);
  });
});

describe('getMatchPenalty', () => {
  it('chỉ tính vi phạm kết thúc ở trận đang xét', () => {
    const sequence = [match(1, [1, 2, 3, 4]), match(2, [1, 2, 3, 4])];
    expect(getMatchPenalty(sequence, 0, DEFAULT_CREW_RULES)).toBe(0);
    expect(getMatchPenalty(sequence, 1, DEFAULT_CREW_RULES)).toBeGreaterThan(0);
  });

  it('luật tắt thì phạt 0', () => {
    const sequence = [match(1, [1, 2, 3, 4]), match(2, [1, 2, 3, 4])];
    expect(
      getMatchPenalty(sequence, 1, { maxRunFullCrew: null, maxRunNearCrew: null }),
    ).toBe(0);
  });
});
