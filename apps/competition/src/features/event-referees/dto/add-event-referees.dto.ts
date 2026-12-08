import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PG_INT_MAX, REFEREE_NOTE_MAX_LENGTH } from '../../../common/constants';
import { trimStringField } from '../../../common/validators';

// Số hồ sơ tối đa thêm vào giải trong một lần.
export const ADD_REFEREES_MAX_PICKS = 100;

// Một hồ sơ BTC chọn thêm vào giải.
export class EventRefereePickDto {
  /**
   * Id hồ sơ trọng tài trong hệ thống
   * @example 7
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  referee_id!: number;

  /**
   * Trọng tài trung lập; không gửi là false
   * @example false
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_neutral?: boolean;

  /**
   * Ghi chú, tối đa 255 ký tự; không gửi là chuỗi rỗng
   * @example "Chỉ trực ngày 2"
   */
  @Transform(trimStringField)
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(REFEREE_NOTE_MAX_LENGTH)
  note?: string;
}

// Dữ liệu BTC gửi khi thêm trọng tài vào giải: từng hồ sơ được xử lý riêng, hồ sơ lỗi không làm hỏng hồ sơ khác.
export class AddEventRefereesDto {
  /**
   * Các hồ sơ cần thêm, 1–100 phần tử
   */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(ADD_REFEREES_MAX_PICKS)
  @ValidateNested({ each: true })
  @Type(() => EventRefereePickDto)
  picks!: EventRefereePickDto[];
}
