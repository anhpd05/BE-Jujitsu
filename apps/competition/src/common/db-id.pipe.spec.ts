import { BadRequestException } from '@nestjs/common';
import { PG_INT_MAX } from './constants';
import { ParseDbIdPipe } from './db-id.pipe';

describe('ParseDbIdPipe', () => {
  const pipe = new ParseDbIdPipe();

  it('nhận số nguyên dương trong giới hạn integer của Postgres', () => {
    expect(pipe.transform('1')).toBe(1);
    expect(pipe.transform(String(PG_INT_MAX))).toBe(PG_INT_MAX);
  });

  it('từ chối 0, số âm, số thập phân, chữ và số quá lớn (không để xuống Postgres thành lỗi 500)', () => {
    for (const value of ['0', '-1', '1.5', 'abc', '', String(PG_INT_MAX + 1)]) {
      expect(() => pipe.transform(value)).toThrow(
        new BadRequestException('INVALID_ID'),
      );
    }
  });
});
