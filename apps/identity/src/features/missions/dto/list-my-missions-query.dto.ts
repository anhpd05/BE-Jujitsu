import { IsIn, ValidateIf } from 'class-validator';
import { MISSION_PERIODS, type MissionPeriod } from '../types/missions.types';

// Query của GET /me/missions: kỳ cần xem (mặc định DAILY).
export class ListMyMissionsQueryDto {
  /** DAILY (mặc định) hoặc WEEKLY */
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(MISSION_PERIODS)
  period?: MissionPeriod;
}
