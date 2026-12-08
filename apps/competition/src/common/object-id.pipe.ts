import {
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import { isValidObjectId } from 'mongoose';

// Dạng ObjectId của Mongo: đúng 24 ký tự hex. isValidObjectId của mongoose nhận cả chuỗi 12 ký tự bất kỳ nên kiểm thêm.
const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

// Pipe cho tham số đường dẫn là id của document Mongo (vd. /admin/announcements/:id): sai dạng thì 400 INVALID_ID,
// cùng mã lỗi với ParseDbIdPipe để FE xử lý chung.
@Injectable()
export class ParseObjectIdPipe implements PipeTransform<string, string> {
  // Trả nguyên chuỗi id khi đúng dạng ObjectId; sai dạng thì ném 400.
  transform(value: string): string {
    if (!OBJECT_ID_PATTERN.test(value) || !isValidObjectId(value)) {
      throw new BadRequestException('INVALID_ID');
    }
    return value;
  }
}
