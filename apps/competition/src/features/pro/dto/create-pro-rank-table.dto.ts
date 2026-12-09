import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { CODE_MAX_LENGTH, NAME_MAX_LENGTH } from '../../../common/constants';
import {
  trimStringField,
  upperCaseStringField,
} from '../../../common/validators';

// Tạo bảng xếp hạng mới (rỗng); mã không trùng bảng chưa xóa.
export class CreateProRankTableDto {
  /**
   * Mã bảng, lưu chữ hoa
   * @example "NWM66"
   */
  @Transform(upperCaseStringField)
  @IsString()
  @Length(1, CODE_MAX_LENGTH)
  code!: string;

  /**
   * Tên bảng
   * @example "Ne-Waza Nam 66kg"
   */
  @Transform(trimStringField)
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  label!: string;
}
