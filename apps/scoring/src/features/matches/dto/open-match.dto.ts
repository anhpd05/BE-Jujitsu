import { Type } from 'class-transformer';
import {
  IsDefined,
  IsObject,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';
import { OPEN_ID_MAX_LENGTH } from '../../../common/constants';
import { MatchSnapshotDto } from './match-snapshot.dto';

// Body lệnh mở trận.
export class OpenMatchDto {
  /**
   * Mã lần mở trận do laptop sân tạo, 1–64 ký tự
   * @example "open-20261209-0001"
   */
  @IsString()
  @Length(1, OPEN_ID_MAX_LENGTH)
  openId!: string;

  /** Thông tin trận lấy từ gói ngày. */
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => MatchSnapshotDto)
  match!: MatchSnapshotDto;
}
