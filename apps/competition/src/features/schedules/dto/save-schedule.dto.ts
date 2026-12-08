import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, ValidateNested } from 'class-validator';
import {
  MAX_COMPETITION_DAYS,
  MAX_SLOTS_PER_EVENT,
} from '../../../common/constants';
import { ScheduleDayDto } from './schedule-day.dto';
import { ScheduleSlotDto } from './schedule-slot.dto';

// Bảng xếp sàn nháp của giải: các ngày và các sàn (kèm hàng chờ). Sàn có trong DB mà không có ở đây bị xóa.
export class SaveScheduleDto {
  /** Các ngày thi đấu; ngày không có sàn nào thì không lưu */
  @IsArray()
  @ArrayMaxSize(MAX_COMPETITION_DAYS)
  @ValidateNested({ each: true })
  @Type(() => ScheduleDayDto)
  days!: ScheduleDayDto[];

  /** Các sàn của mọi ngày */
  @IsArray()
  @ArrayMaxSize(MAX_SLOTS_PER_EVENT)
  @ValidateNested({ each: true })
  @Type(() => ScheduleSlotDto)
  slots!: ScheduleSlotDto[];
}
