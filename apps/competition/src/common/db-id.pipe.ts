import {
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import { PG_INT_MAX } from './constants';

// Pipe cho tham số đường dẫn là id SERIAL (vd. /admin/clubs/:id): nhận số nguyên từ 1 đến PG_INT_MAX, sai thì 400
// INVALID_ID. Dùng thay ParseIntPipe vì ParseIntPipe để lọt số quá lớn, xuống Postgres thành lỗi 500.
@Injectable()
export class ParseDbIdPipe implements PipeTransform<string, number> {
  // Đổi chuỗi id thành số; không phải số nguyên dương trong giới hạn integer của Postgres thì ném 400.
  transform(value: string): number {
    const id = /^\d+$/.test(value) ? Number(value) : Number.NaN;
    if (!Number.isSafeInteger(id) || id < 1 || id > PG_INT_MAX) {
      throw new BadRequestException('INVALID_ID');
    }
    return id;
  }
}
