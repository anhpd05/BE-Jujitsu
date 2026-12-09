// Đồng hồ chính của hiệp: hàm thuần nhận giờ hiện tại `now` (epoch ms của laptop), không đọc Redis, không hẹn giờ.
// Máy trạng thái theo MMA (Docs/core-cham-diem.md mục 6.3):
//   IDLE/PAUSED --timer_start--> RUNNING --timer_pause--> PAUSED --timer_reset--> IDLE
//   RUNNING --hết giờ (hoặc timer_adjust kéo về 0)--> STOPPED; STOPPED không nhận lệnh nào (lát chuyển hiệp xử lý).
import {
  ROUND_SECONDS_MAX,
  TIMER_ADJUST_MAX_SECONDS,
} from '../../common/constants';
import type { IClock, IRoundTimer } from './live-state';

// Tên sự kiện socket FE gửi, giống tên sự kiện của MMA.
export const TIMER_EVENTS = [
  'timer_start',
  'timer_pause',
  'timer_reset',
  'timer_adjust',
  'timer_set_duration',
] as const;

export type TimerCommand =
  | { type: 'timer_start' }
  | { type: 'timer_pause' }
  | { type: 'timer_reset' }
  | { type: 'timer_adjust'; seconds: number }
  | { type: 'timer_set_duration'; seconds: number };

/**
 * Đồng hồ mà nút trên màn hình đang nhắm: trận và hiệp FE đang hiển thị. Venue đối chiếu với trận, hiệp hiện hành
 * trước khi ghi, để lệnh bấm cho hiệp 1 không rơi vào hiệp 2 khi đồng hồ vừa chuyển hiệp.
 */
export interface ITimerTarget {
  matchId: number;
  round: number;
}

/** Lý do từ chối lệnh, FE hiện câu báo theo mã. */
export type TimerRejectCode = 'CLOCK_RUNNING' | 'CLOCK_STOPPED';

/** Kết quả áp lệnh: timer mới + dòng nhật ký, hoặc null nếu lệnh không đổi gì (bấm Tạm dừng khi đã dừng). */
export type TimerResult =
  { timer: IRoundTimer; message: string } | null | { reject: TimerRejectCode };

// Đọc lệnh từ sự kiện socket: payload {matchId, round} (+ seconds cho adjust, set_duration). Payload sai (thiếu đích,
// giây không phải số nguyên, quá giới hạn) → null.
export function parseTimerCommand(
  event: (typeof TIMER_EVENTS)[number],
  payload: unknown,
): { target: ITimerTarget; command: TimerCommand } | null {
  const body = (payload ?? {}) as {
    matchId?: unknown;
    round?: unknown;
    seconds?: unknown;
  };
  if (!isPositiveInt(body.matchId) || !isPositiveInt(body.round)) return null;
  const target = { matchId: body.matchId, round: body.round };
  if (event === 'timer_adjust' || event === 'timer_set_duration') {
    const { seconds } = body;
    if (typeof seconds !== 'number' || !Number.isInteger(seconds)) return null;
    const valid =
      event === 'timer_adjust'
        ? seconds !== 0 && Math.abs(seconds) <= TIMER_ADJUST_MAX_SECONDS
        : seconds >= 1 && seconds <= ROUND_SECONDS_MAX;
    return valid ? { target, command: { type: event, seconds } } : null;
  }
  return { target, command: { type: event } };
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

// Số giây còn lại của đồng hồ (có thể âm khi đã quá hạn mà chưa xử lý hết giờ).
export function remainingSeconds(clock: IClock, now: number): number {
  const running =
    clock.lastStartedAt === null ? 0 : (now - clock.lastStartedAt) / 1000;
  return clock.durationSeconds - (clock.accumulated + running);
}

// Mốc hết giờ (epoch ms) khi đang chạy, không chạy thì null.
export function deadlineOf(timer: IRoundTimer): number | null {
  const { mainTimer } = timer;
  if (timer.status !== 'RUNNING' || mainTimer.lastStartedAt === null)
    return null;
  return (
    mainTimer.lastStartedAt +
    (mainTimer.durationSeconds - mainTimer.accumulated) * 1000
  );
}

// Áp một lệnh đồng hồ.
export function applyTimerCommand(
  timer: IRoundTimer,
  command: TimerCommand,
  now: number,
): TimerResult {
  if (timer.status === 'STOPPED') return { reject: 'CLOCK_STOPPED' };
  const label = `hiệp ${timer.round}`;
  switch (command.type) {
    case 'timer_start':
      if (timer.status === 'RUNNING') return null;
      return {
        timer: {
          ...timer,
          status: 'RUNNING',
          mainTimer: { ...timer.mainTimer, lastStartedAt: now },
        },
        message: `${timer.status === 'PAUSED' ? 'Tiếp tục' : 'Bắt đầu'} đồng hồ ${label}`,
      };
    case 'timer_pause':
      if (timer.status !== 'RUNNING') return null;
      return {
        timer: {
          ...timer,
          status: 'PAUSED',
          mainTimer: foldElapsed(timer.mainTimer, now, null),
        },
        message: 'Tạm dừng đồng hồ',
      };
    case 'timer_reset':
      if (timer.status === 'RUNNING') return { reject: 'CLOCK_RUNNING' };
      return {
        timer: {
          ...timer,
          status: 'IDLE',
          mainTimer: { ...timer.mainTimer, accumulated: 0 },
        },
        message: `Đặt lại đồng hồ ${label}`,
      };
    case 'timer_set_duration':
      if (timer.status === 'RUNNING') return { reject: 'CLOCK_RUNNING' };
      return {
        timer: {
          ...timer,
          mainTimer: {
            durationSeconds: command.seconds,
            lastStartedAt: null,
            accumulated: 0,
          },
        },
        message: `Đặt thời lượng ${label}: ${minutesText(command.seconds)}`,
      };
    case 'timer_adjust':
      return adjust(timer, command.seconds, now);
  }
}

// Cộng (+) hoặc trừ (−) giây vào giờ còn lại. Đang chạy mà kéo về 0 → hết giờ như MMA; đang đứng thì dừng ở 0.
function adjust(timer: IRoundTimer, seconds: number, now: number): TimerResult {
  const running = timer.status === 'RUNNING';
  const folded = foldElapsed(timer.mainTimer, now, running ? now : null);
  const accumulated = Math.min(
    folded.accumulated - seconds,
    folded.durationSeconds,
  );
  const message = `Chỉnh đồng hồ ${seconds > 0 ? '+' : '−'}${Math.abs(seconds)} giây`;
  const next = { ...timer, mainTimer: { ...folded, accumulated } };
  if (running && accumulated >= folded.durationSeconds)
    return {
      timer: stopped(next),
      message: `${message}, hết giờ hiệp ${timer.round}`,
    };
  return { timer: next, message };
}

// Hết giờ khi đang chạy và đã quá mốc: STOPPED, còn 0 giây. Chưa tới hạn (hoặc không chạy) → null.
export function expireIfDue(
  timer: IRoundTimer,
  now: number,
): { timer: IRoundTimer; message: string } | null {
  const deadline = deadlineOf(timer);
  if (deadline === null || now < deadline) return null;
  return { timer: stopped(timer), message: `Hết giờ hiệp ${timer.round}` };
}

function stopped(timer: IRoundTimer): IRoundTimer {
  return {
    ...timer,
    status: 'STOPPED',
    mainTimer: {
      ...timer.mainTimer,
      lastStartedAt: null,
      accumulated: timer.mainTimer.durationSeconds,
    },
  };
}

// Dồn thời gian đã chạy vào accumulated, rồi đặt mốc bắt đầu mới (null = đứng).
function foldElapsed(
  clock: IClock,
  now: number,
  lastStartedAt: number | null,
): IClock {
  const elapsed =
    clock.lastStartedAt === null ? 0 : (now - clock.lastStartedAt) / 1000;
  return {
    ...clock,
    accumulated: Math.min(clock.accumulated + elapsed, clock.durationSeconds),
    lastStartedAt,
  };
}

// 300 → "5:00".
function minutesText(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
