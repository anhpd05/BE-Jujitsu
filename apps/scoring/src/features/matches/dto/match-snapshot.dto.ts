import { Type } from 'class-transformer';
import {
  IsDefined,
  IsInt,
  IsObject,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  NAME_MAX_LENGTH,
  PG_INT_MAX,
  ROUND_LABEL_MAX_LENGTH,
} from '../../../common/constants';
import type { IMatchSnapshot } from '../types/matches.types';
import { SnapshotSideDto } from './snapshot-side.dto';

// Thông tin trận laptop sân lấy từ gói ngày, gửi kèm để tra phiếu theo số trận và hiện tên VĐV.
export class MatchSnapshotDto implements IMatchSnapshot {
  /**
   * Id giải
   * @example 11
   */
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  eventId!: number;

  /**
   * Số trận trong giải; phải gửi, null là trận chưa có số
   * @example 3
   */
  @IsDefined()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(PG_INT_MAX)
  bout!: number | null;

  /**
   * Hạng mục thi đấu, 1–255 ký tự
   * @example "Nam 62kg"
   */
  @IsString()
  @Length(1, NAME_MAX_LENGTH)
  category!: string;

  /**
   * Tên vòng đấu, 1–100 ký tự
   * @example "Tứ kết"
   */
  @IsString()
  @Length(1, ROUND_LABEL_MAX_LENGTH)
  round!: string;

  /** Góc đỏ. */
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SnapshotSideDto)
  red!: SnapshotSideDto;

  /** Góc xanh. */
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SnapshotSideDto)
  blue!: SnapshotSideDto;
}
