import { IsString, MaxLength } from 'class-validator';
import { NAME_MAX_LENGTH } from '../../../common/constants';
import type { ISnapshotSide } from '../types/matches.types';

// Một góc (đỏ hoặc xanh) trong thông tin trận.
export class SnapshotSideDto implements ISnapshotSide {
  /**
   * Tên VĐV, tối đa 255 ký tự
   * @example "Nguyễn Văn A"
   */
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  name!: string;

  /**
   * Tên CLB, tối đa 255 ký tự
   * @example "CLB Hà Nội"
   */
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  club!: string;
}
