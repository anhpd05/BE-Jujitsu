import { stripDiacritics } from './utils';

describe('stripDiacritics', () => {
  it('bỏ dấu thanh, dấu mũ và đ, giữ nguyên hoa thường', () => {
    expect(stripDiacritics('Trần Đức Ánh')).toBe('Tran Duc Anh');
    expect(stripDiacritics('đoàn Thừa Thiên Huế')).toBe('doan Thua Thien Hue');
  });

  it('giữ nguyên chữ không dấu, số và ký tự khác', () => {
    expect(stripDiacritics('CLB 77kg - 50%')).toBe('CLB 77kg - 50%');
  });
});
