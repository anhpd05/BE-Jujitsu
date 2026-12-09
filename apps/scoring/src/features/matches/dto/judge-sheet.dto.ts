import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsObject,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { NAME_MAX_LENGTH } from '../../../common/constants';
import type { IJudgeSheet } from '../types/matches.types';
import { CornerSheetDto } from './corner-sheet.dto';

// Phiếu một giám định trong một hiệp đã duyệt.
export class JudgeSheetDto implements IJudgeSheet {
  /**
   * Ghế giám định: J1 đến J5
   * @example "J1"
   */
  @Matches(/^J[1-5]$/)
  seat!: string;

  /**
   * Tên giám định, tối đa 255 ký tự
   * @example "Trần Văn B"
   */
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  name!: string;

  /** Ghế không nộp phiếu lúc trọng tài trưởng duyệt hiệp. */
  @IsBoolean()
  skipped!: boolean;

  /** Điểm góc đỏ. */
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CornerSheetDto)
  red!: CornerSheetDto;

  /** Điểm góc xanh. */
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CornerSheetDto)
  blue!: CornerSheetDto;
}
