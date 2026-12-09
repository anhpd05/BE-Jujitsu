import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';
import {
  MAX_JUDGES_PER_ROUND,
  OPEN_ID_MAX_LENGTH,
} from '../../../common/constants';
import { JudgeSheetDto } from './judge-sheet.dto';

// Body lệnh lưu phiếu đã duyệt của một hiệp; gửi lại cùng hiệp thì ghi đè.
export class SaveRoundDto {
  /**
   * Mã lần mở trận hiện hành, 1–64 ký tự
   * @example "open-20261209-0001"
   */
  @IsString()
  @Length(1, OPEN_ID_MAX_LENGTH)
  openId!: string;

  /** Phiếu của các giám định, 1–5 phiếu, mỗi ghế một phiếu. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_JUDGES_PER_ROUND)
  @ArrayUnique((judge: JudgeSheetDto) => judge.seat)
  @ValidateNested({ each: true })
  @Type(() => JudgeSheetDto)
  judges!: JudgeSheetDto[];
}
