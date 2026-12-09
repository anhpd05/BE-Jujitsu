import {
  computeWeighDayStats,
  decideWeighOutcome,
  parseWeightLimit,
} from './weigh-in.utils';

describe('parseWeightLimit', () => {
  it('đọc hạng cân số, bỏ qua hạng "+" và không chia cân', () => {
    expect(parseWeightLimit('60')).toBe(60);
    expect(parseWeightLimit('57.5')).toBe(57.5);
    expect(parseWeightLimit('+94')).toBeNull();
    expect(parseWeightLimit(null)).toBeNull();
  });
});

describe('decideWeighOutcome', () => {
  it('hai góc đạt thì đánh thường', () => {
    expect(decideWeighOutcome('PASS', 'PASS')).toEqual({
      kind: 'OK',
      winCorner: null,
    });
  });

  it('một góc rớt thì góc kia thắng WO', () => {
    expect(decideWeighOutcome('FAIL', 'PASS')).toEqual({
      kind: 'WALKOVER',
      winCorner: 'BLUE',
    });
    expect(decideWeighOutcome('PASS', 'FAIL')).toEqual({
      kind: 'WALKOVER',
      winCorner: 'RED',
    });
  });

  it('hai góc rớt thì giữ chờ, không tự ghi kết quả', () => {
    expect(decideWeighOutcome('FAIL', 'FAIL').kind).toBe('NO_WINNER');
  });

  it('góc chưa có người hoặc chưa cân thì giữ chờ', () => {
    expect(decideWeighOutcome('TBD', 'FAIL').kind).toBe('HELD');
    expect(decideWeighOutcome('PASS', null).kind).toBe('HELD');
    expect(decideWeighOutcome(null, null).kind).toBe('HELD');
  });
});

describe('computeWeighDayStats', () => {
  it('mỗi hồ sơ tính một lần dù đứng ở nhiều góc, góc chờ đếm riêng', () => {
    const stats = computeWeighDayStats([
      { registrationId: 1, status: 'PASS', hasInput: true },
      { registrationId: 1, status: 'PASS', hasInput: true },
      { registrationId: 2, status: 'FAIL', hasInput: true },
      { registrationId: 3, status: null, hasInput: false },
      { registrationId: null, status: null, hasInput: false },
    ]);
    expect(stats).toEqual({
      total: 3,
      corners: 5,
      tbd: 1,
      weighed: 2,
      passed: 1,
      failed: 1,
      entered: 2,
      pending: 1,
    });
  });
});
