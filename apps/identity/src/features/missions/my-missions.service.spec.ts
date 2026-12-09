import {
  applyProgress,
  dayKey,
  periodResetsAt,
  streakState,
  weekDayKeys,
  weekKey,
} from './my-missions.service';

describe('weekDayKeys', () => {
  it('7 ngày từ thứ Hai đến Chủ nhật theo giờ VN, kể cả sang tháng', () => {
    const keys = weekDayKeys(new Date('2026-12-09T05:00:00Z')); // thứ Tư
    expect(keys[0]).toBe('2026-12-07');
    expect(keys[6]).toBe('2026-12-13');
    expect(weekDayKeys(new Date('2026-12-31T05:00:00Z'))[6]).toBe(
      '2027-01-03',
    );
  });
});

describe('mốc ngày/tuần theo giờ VN', () => {
  it('17:30 UTC đã sang ngày mới ở VN', () => {
    expect(dayKey(new Date('2026-12-09T16:59:00Z'))).toBe('2026-12-09');
    expect(dayKey(new Date('2026-12-09T17:00:00Z'))).toBe('2026-12-10');
  });

  it('tuần ISO bắt đầu thứ Hai, kể cả quanh năm mới', () => {
    expect(weekKey(new Date('2026-12-09T05:00:00Z'))).toBe('2026-W50');
    // Chủ nhật 13/12 23:00 VN vẫn tuần 50; thứ Hai 14/12 0:00 VN sang tuần 51.
    expect(weekKey(new Date('2026-12-13T16:00:00Z'))).toBe('2026-W50');
    expect(weekKey(new Date('2026-12-13T17:00:00Z'))).toBe('2026-W51');
    expect(weekKey(new Date('2027-01-01T05:00:00Z'))).toBe('2026-W53');
  });

  it('lúc reset: nửa đêm VN kế tiếp và 0 giờ thứ Hai kế tiếp', () => {
    const now = new Date('2026-12-09T05:00:00Z'); // thứ Tư
    expect(periodResetsAt('DAILY', now).toISOString()).toBe(
      '2026-12-09T17:00:00.000Z',
    );
    expect(periodResetsAt('WEEKLY', now).toISOString()).toBe(
      '2026-12-13T17:00:00.000Z',
    );
  });
});

describe('applyProgress', () => {
  const row = { progress: 1, status: 'IN_PROGRESS' as const, seenRefs: ['a'] };

  it('cộng ref mới, đủ target thì CLAIMABLE', () => {
    expect(applyProgress(row, 2, 'b')).toEqual({
      progress: 2,
      status: 'CLAIMABLE',
      seenRefs: ['a', 'b'],
    });
  });

  it('ref trùng trong kỳ hoặc đã đủ thì không đổi', () => {
    expect(applyProgress(row, 3, 'a')).toBeNull();
    expect(applyProgress({ ...row, status: 'CLAIMED' }, 3, 'z')).toBeNull();
  });
});

describe('streakState', () => {
  const today = '2026-12-09';
  const yesterday = '2026-12-08';

  it('nhận hôm qua thì nối tiếp, nhận hôm nay thì đã nhận', () => {
    expect(
      streakState({ day: 3, lastClaimedOn: yesterday }, today, yesterday),
    ).toEqual({ day: 3, claimedToday: false });
    expect(
      streakState({ day: 4, lastClaimedOn: today }, today, yesterday),
    ).toEqual({ day: 4, claimedToday: true });
  });

  it('bỏ lỡ một ngày hoặc đã đủ 7 ngày thì về 0', () => {
    expect(
      streakState({ day: 5, lastClaimedOn: '2026-12-07' }, today, yesterday),
    ).toEqual({ day: 0, claimedToday: false });
    expect(
      streakState({ day: 7, lastClaimedOn: yesterday }, today, yesterday),
    ).toEqual({ day: 0, claimedToday: false });
    expect(streakState(null, today, yesterday)).toEqual({
      day: 0,
      claimedToday: false,
    });
  });
});
