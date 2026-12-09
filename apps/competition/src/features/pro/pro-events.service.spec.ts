import { fromVnLocal, toVnLocal } from '../../common/utils';
import {
  cardAfterAdd,
  cardAfterMove,
  resultChanged,
} from './pro-events.service';

const slot = (id: number, isMainEvent = false) => ({ id, isMainEvent });

describe('cardAfterAdd', () => {
  it('thêm trận thường vào thẻ chưa có main event thì đứng cuối', () => {
    expect(cardAfterAdd([slot(1), slot(2)], 3, false)).toEqual([
      slot(1),
      slot(2),
      slot(3),
    ]);
  });

  it('trận thường chen trước main event', () => {
    expect(cardAfterAdd([slot(1), slot(2, true)], 3, false)).toEqual([
      slot(1),
      slot(3),
      slot(2, true),
    ]);
  });

  it('main event mới đứng cuối, main event cũ thành trận thường giữ chỗ', () => {
    expect(cardAfterAdd([slot(1), slot(2, true)], 3, true)).toEqual([
      slot(1),
      slot(2),
      slot(3, true),
    ]);
  });

  it('bỏ qua trận vừa thêm nếu đã nằm trong thẻ', () => {
    expect(cardAfterAdd([slot(1, true), slot(2)], 2, false)).toEqual([
      slot(2),
      slot(1, true),
    ]);
  });
});

describe('cardAfterMove', () => {
  it('đổi chỗ với trận kề', () => {
    expect(cardAfterMove([slot(1), slot(2), slot(3)], 2, -1)).toEqual([
      slot(2),
      slot(1),
      slot(3),
    ]);
  });

  it('trả null khi đã ở đầu, cuối hoặc không có trận', () => {
    expect(cardAfterMove([slot(1), slot(2)], 1, -1)).toBeNull();
    expect(cardAfterMove([slot(1), slot(2)], 2, 1)).toBeNull();
    expect(cardAfterMove([slot(1)], 9, 1)).toBeNull();
  });
});

describe('resultChanged', () => {
  const red = { winner: 'RED', method: 'SUBMISSION' } as const;

  it('đổi người thắng, đổi hình thức hay xóa kết quả đều là thay đổi', () => {
    expect(resultChanged(red, { winner: 'BLUE', method: 'SUBMISSION' })).toBe(
      true,
    );
    expect(resultChanged(red, { winner: 'RED', method: 'DECISION' })).toBe(
      true,
    );
    expect(resultChanged(red, { winner: null, method: null })).toBe(true);
  });

  it('gửi lại đúng kết quả cũ không phải thay đổi', () => {
    expect(resultChanged(red, { ...red })).toBe(false);
    expect(
      resultChanged(
        { winner: null, method: null },
        { winner: null, method: null },
      ),
    ).toBe(false);
  });
});

describe('giờ VN của event', () => {
  it('đổi qua lại giữ nguyên giờ VN', () => {
    const date = fromVnLocal('2026-12-05T19:00');
    expect(date.toISOString()).toBe('2026-12-05T12:00:00.000Z');
    expect(toVnLocal(date)).toBe('2026-12-05T19:00');
  });

  it('qua nửa đêm UTC vẫn đúng ngày VN', () => {
    expect(toVnLocal(new Date('2026-12-05T18:30:00Z'))).toBe(
      '2026-12-06T01:30',
    );
  });
});
