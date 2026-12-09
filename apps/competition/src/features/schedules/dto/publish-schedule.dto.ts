import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsObject,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_COMPETITION_DAYS } from '../../../common/constants';
import { SaveScheduleDto } from './save-schedule.dto';

export const PUBLISH_SCOPES = ['day', 'all'] as const;
export type PublishScope = (typeof PUBLISH_SCOPES)[number];

// Lưu bảng xếp sàn rồi công bố một ngày hoặc cả giải trong cùng một lần ghi.
export class PublishScheduleDto {
  /** Bảng xếp sàn, như body của PUT schedule (bắt buộc) */
  @IsObject()
  @ValidateNested()
  @Type(() => SaveScheduleDto)
  board!: SaveScheduleDto;

  /**
   * Phạm vi công bố: day (một ngày) hoặc all (cả giải)
   * @example "day"
   */
  @IsIn(PUBLISH_SCOPES)
  scope!: PublishScope;

  /**
   * Ngày công bố khi scope = day (phải có trong board.days); scope = all thì bỏ qua
   * @example 1
   */
  @IsInt()
  @Min(1)
  @Max(MAX_COMPETITION_DAYS)
  day!: number;
}
