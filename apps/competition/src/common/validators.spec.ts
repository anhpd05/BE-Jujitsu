import { isValidBirthDate } from './validators';

describe('isValidBirthDate', () => {
  it('nhận ngày có thật dạng YYYY-MM-DD, kể cả 29/02 năm nhuận', () => {
    expect(isValidBirthDate('2008-05-17')).toBe(true);
    expect(isValidBirthDate('2004-02-29')).toBe(true);
  });

  it('từ chối ngày không có trên lịch (31/02, 29/02 năm thường, tháng 13)', () => {
    expect(isValidBirthDate('2008-02-31')).toBe(false);
    expect(isValidBirthDate('2007-02-29')).toBe(false);
    expect(isValidBirthDate('2008-13-01')).toBe(false);
  });

  it('từ chối sai dạng, ngày ở tương lai, trước năm 1900 và giá trị không phải chuỗi', () => {
    expect(isValidBirthDate('17/05/2008')).toBe(false);
    expect(isValidBirthDate('2008-5-17')).toBe(false);
    expect(isValidBirthDate(`${new Date().getUTCFullYear() + 1}-01-01`)).toBe(
      false,
    );
    expect(isValidBirthDate('1899-12-31')).toBe(false);
    expect(isValidBirthDate(20080517)).toBe(false);
  });
});
