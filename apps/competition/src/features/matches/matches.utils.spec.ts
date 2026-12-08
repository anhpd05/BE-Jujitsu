import {
  formatMinutesAsTime,
  formatRoundLabel,
  getPlannedStartMinutes,
  parseTimeToMinutes,
} from './matches.utils';

// Sàn mở 08:00, trễ 10 phút, mỗi trận 5 phút + nghỉ 2 phút.
const SLOT = {
  startTime: '08:00:00',
  delayMinutes: 10,
  matchMinutes: 5,
  restMinutes: 2,
};

describe('formatRoundLabel', () => {
  it('KO 4 vòng (16 người): Vòng 1/8, Tứ kết, Bán kết, Chung kết', () => {
    expect(
      [1, 2, 3, 4].map((round) => formatRoundLabel(true, 4, round)),
    ).toEqual(['Vòng 1/8', 'Tứ kết', 'Bán kết', 'Chung kết']);
  });

  it('KO 5 vòng (32 người): vòng đầu chưa có tên riêng là "Vòng 1"', () => {
    expect(formatRoundLabel(true, 5, 1)).toBe('Vòng 1');
    expect(formatRoundLabel(true, 5, 2)).toBe('Vòng 1/8');
  });

  it('KO 1 vòng (2 người): trận duy nhất là Chung kết', () => {
    expect(formatRoundLabel(true, 1, 1)).toBe('Chung kết');
  });

  it('vòng tròn luôn là "Vòng r", kể cả vòng cuối', () => {
    expect([1, 3, 5].map((round) => formatRoundLabel(false, 5, round))).toEqual(
      ['Vòng 1', 'Vòng 3', 'Vòng 5'],
    );
  });
});

describe('giờ dự kiến', () => {
  it('parseTimeToMinutes nhận cả HH:MM và HH:MM:SS', () => {
    expect(parseTimeToMinutes('08:30')).toBe(510);
    expect(parseTimeToMinutes('08:30:00')).toBe(510);
  });

  it('trận đầu hàng chờ bắt đầu sau độ trễ; trận thứ 3 thêm 2 lượt (thi đấu + nghỉ)', () => {
    expect(formatMinutesAsTime(getPlannedStartMinutes(SLOT, 0))).toBe('08:10');
    expect(formatMinutesAsTime(getPlannedStartMinutes(SLOT, 2))).toBe('08:24');
  });

  it('formatMinutesAsTime thêm số 0 đứng đầu và quay về 00 khi qua nửa đêm', () => {
    expect(formatMinutesAsTime(65)).toBe('01:05');
    expect(formatMinutesAsTime(1500)).toBe('01:00');
  });
});
