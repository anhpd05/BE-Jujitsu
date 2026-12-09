import type { ProFighter } from '../entities/pro-fighter.entity';
import type { ProLeague } from '../entities/pro-league.entity';

// Giá trị cho phép của các cột enum nhánh PRO; entity, DTO và hàm thuần dùng chung các mảng này.

// Loại hệ thống giải: PRO đơn ngày, Road to, phong trào nhiều ngày, phong trào khu vực.
export const LEAGUE_KINDS = [
  'PRO_EVENT',
  'PRO_ROAD',
  'AMATEUR_MULTI',
  'AMATEUR_REGION',
] as const;
export type LeagueKind = (typeof LEAGUE_KINDS)[number];

// Màu thẻ (góc quen thuộc) của võ sĩ PRO.
export const FIGHTER_CORNERS = ['RED', 'BLUE'] as const;
export type FighterCorner = (typeof FIGHTER_CORNERS)[number];

// Trạng thái event PRO.
export const PRO_EVENT_STATUSES = ['UPCOMING', 'LIVE', 'ENDED'] as const;
export type ProEventStatus = (typeof PRO_EVENT_STATUSES)[number];

// Kết quả một trận trên thẻ đấu: góc thắng (hoặc hòa) và hình thức.
export const BOUT_WINNERS = ['RED', 'BLUE', 'DRAW'] as const;
export type BoutWinner = (typeof BOUT_WINNERS)[number];
export const BOUT_METHODS = [
  'DECISION',
  'SUBMISSION',
  'KO',
  'TKO',
  'DRAW',
] as const;
export type BoutMethod = (typeof BOUT_METHODS)[number];

// Kết quả đã ghi của một trận; null = chưa đấu.
export interface IBoutResult {
  winner: BoutWinner;
  method: BoutMethod;
}

// Thành tích thắng/thua/hòa của một võ sĩ.
export interface IFighterRecord {
  win: number;
  loss: number;
  draw: number;
}

// Một hệ thống giải kèm số event PRO đang có (chưa xóa).
export interface IProLeagueWithEvents {
  league: ProLeague;
  liveEvents: number;
}

// Một võ sĩ kèm thành tích tổng (gốc + kết quả trên thẻ đấu).
export interface IProFighterWithRecord {
  fighter: ProFighter;
  record: IFighterRecord;
}
