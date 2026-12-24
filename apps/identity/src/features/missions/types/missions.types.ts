import type { Mission } from '../entities/mission.entity';

// Kỳ của nhiệm vụ: làm lại mỗi ngày hoặc mỗi tuần (giờ VN, tuần bắt đầu thứ Hai).
export const MISSION_PERIODS = ['DAILY', 'WEEKLY'] as const;
export type MissionPeriod = (typeof MISSION_PERIODS)[number];

// Việc fan phải làm. LOGIN do identity tự cộng; còn lại app báo qua POST /me/missions/:code/progress.
export const MISSION_ACTIONS = [
  'LOGIN',
  'WATCH_VIDEO',
  'WATCH_LIVE',
  'READ_RULES',
  'VIEW_ATHLETE',
  'BUY_PRODUCT',
] as const;
export type MissionAction = (typeof MISSION_ACTIONS)[number];

// Ai cộng tiến độ: CLIENT = app gọi API progress, SYSTEM = server tự cộng (app gọi progress thì 400).
export const MISSION_TRACKINGS = ['CLIENT', 'SYSTEM'] as const;
export type MissionTracking = (typeof MISSION_TRACKINGS)[number];

// Trạng thái nhiệm vụ của một fan trong một kỳ.
export const USER_MISSION_STATUSES = [
  'IN_PROGRESS',
  'CLAIMABLE',
  'CLAIMED',
] as const;
export type UserMissionStatus = (typeof USER_MISSION_STATUSES)[number];

// Lý do cộng (MISSION, STREAK) hoặc trừ (REWARD: đổi quà) Xu trong sổ.
export const COIN_REASONS = ['MISSION', 'STREAK', 'REWARD'] as const;
export type CoinReason = (typeof COIN_REASONS)[number];

// Nhiệm vụ kèm tiến độ của fan trong kỳ hiện tại.
export interface IMyMission {
  mission: Mission;
  progress: number;
  status: UserMissionStatus;
}

// Chuỗi đăng nhập đã tính theo hôm nay: số ngày đã nhận trong chuỗi (0..7) và hôm nay đã nhận chưa.
export interface IStreakState {
  day: number;
  claimedToday: boolean;
}
