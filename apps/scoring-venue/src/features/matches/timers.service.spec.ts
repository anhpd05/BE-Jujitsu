import {
  applyTimerCommand,
  expireIfDue,
  nextTimerRound,
  parseTimerCommand,
  remainingSeconds,
} from './timers.service';
import { newMatchRecords, newRoundTimer } from './matches.utils';
import type { IDayPackageMatch } from '@org/messaging/scoring-competition.contract';
import type { IRoundTimer, TimerCommand } from './types/matches.types';

const T0 = 1_000_000;

function running(accumulated = 0): IRoundTimer {
  const timer = newRoundTimer(1, 180);
  return {
    ...timer,
    status: 'RUNNING',
    mainTimer: { ...timer.mainTimer, lastStartedAt: T0, accumulated },
  };
}

// Áp lệnh, lệnh phải được nhận (không null, không bị từ chối).
function apply(timer: IRoundTimer, command: TimerCommand, now: number) {
  const result = applyTimerCommand(timer, command, now);
  if (!result || 'reject' in result) throw new Error('lệnh không được nhận');
  return result;
}

describe('lệnh đồng hồ', () => {
  it('bắt đầu → chạy 30 giây → tạm dừng: còn 150, nhật ký đúng', () => {
    const started = apply(newRoundTimer(1, 180), { type: 'timer_start' }, T0);
    expect(started.message).toBe('Bắt đầu đồng hồ hiệp 1');
    const paused = apply(started.timer, { type: 'timer_pause' }, T0 + 30_000);
    expect(paused.timer.status).toBe('PAUSED');
    expect(remainingSeconds(paused.timer.mainTimer, T0 + 99_000)).toBe(150);
    const resumed = apply(paused.timer, { type: 'timer_start' }, T0 + 40_000);
    expect(resumed.message).toBe('Tiếp tục đồng hồ hiệp 1');
  });

  it('cộng giây khi đang chạy giữ đồng hồ chạy và dời mốc hết giờ', () => {
    const adjusted = apply(
      running(),
      { type: 'timer_adjust', seconds: 10 },
      T0 + 30_000,
    );
    expect(adjusted.timer.status).toBe('RUNNING');
    expect(remainingSeconds(adjusted.timer.mainTimer, T0 + 30_000)).toBe(160);
    expect(adjusted.message).toBe('Chỉnh đồng hồ +10 giây');
  });

  it('trừ giây về 0 khi đang chạy → hết giờ (STOPPED)', () => {
    const adjusted = apply(
      running(),
      { type: 'timer_adjust', seconds: -600 },
      T0 + 1_000,
    );
    expect(adjusted.timer.status).toBe('STOPPED');
    expect(remainingSeconds(adjusted.timer.mainTimer, T0 + 1_000)).toBe(0);
  });

  it('đặt lại, đổi thời lượng khi đang chạy bị từ chối; đồng hồ đã hết giờ không nhận lệnh', () => {
    expect(applyTimerCommand(running(), { type: 'timer_reset' }, T0)).toEqual({
      reject: 'CLOCK_RUNNING',
    });
    expect(
      applyTimerCommand(
        running(),
        { type: 'timer_set_duration', seconds: 60 },
        T0,
      ),
    ).toEqual({
      reject: 'CLOCK_RUNNING',
    });
    const stopped = { ...running(), status: 'STOPPED' as const };
    expect(applyTimerCommand(stopped, { type: 'timer_start' }, T0)).toEqual({
      reject: 'CLOCK_STOPPED',
    });
  });

  it('tạm dừng khi không chạy, bắt đầu khi đang chạy: không đổi gì', () => {
    expect(
      applyTimerCommand(newRoundTimer(1, 180), { type: 'timer_pause' }, T0),
    ).toBeNull();
    expect(
      applyTimerCommand(running(), { type: 'timer_start' }, T0),
    ).toBeNull();
  });
});

describe('expireIfDue', () => {
  it('chỉ hết giờ khi đã tới mốc lastStartedAt + (duration − accumulated)', () => {
    expect(expireIfDue(running(30), T0 + 149_999)).toBeNull();
    const expired = expireIfDue(running(30), T0 + 150_000);
    expect(expired?.message).toBe('Hết giờ hiệp 1');
    expect(expired?.timer).toMatchObject({
      status: 'STOPPED',
      mainTimer: { lastStartedAt: null, accumulated: 180 },
    });
  });
});

describe('nextTimerRound (hết giờ thì đồng hồ sang hiệp sau như MMA)', () => {
  const { detail } = newMatchRecords(
    { round_count: 2, round_seconds: 180 } as IDayPackageMatch,
    new Date(),
    'open-a',
  );
  const stoppedAt = (round: number): IRoundTimer => ({
    ...newRoundTimer(round, 180),
    status: 'STOPPED',
  });

  it('hiệp chính chưa cuối → hiệp sau; hiệp cuối, hiệp phụ, đồng hồ chưa dừng → không sang', () => {
    expect(nextTimerRound(stoppedAt(1), detail)).toBe(2);
    expect(nextTimerRound(stoppedAt(2), detail)).toBeNull();
    expect(nextTimerRound(stoppedAt(3), { ...detail, ot_round: 3 })).toBeNull();
    expect(nextTimerRound(running(), detail)).toBeNull();
  });
});

describe('parseTimerCommand', () => {
  const target = { matchId: 21, round: 1 };

  it('cần đích {matchId, round}; giây phải là số nguyên trong giới hạn', () => {
    expect(
      parseTimerCommand('timer_adjust', { ...target, seconds: -10 }),
    ).toEqual({ target, command: { type: 'timer_adjust', seconds: -10 } });
    expect(parseTimerCommand('timer_start', target)).toEqual({
      target,
      command: { type: 'timer_start' },
    });
    expect(parseTimerCommand('timer_start', { matchId: 21 })).toBeNull();
    expect(parseTimerCommand('timer_start', 'rác')).toBeNull();
    expect(
      parseTimerCommand('timer_adjust', { ...target, seconds: 0 }),
    ).toBeNull();
    expect(
      parseTimerCommand('timer_adjust', { ...target, seconds: 1.5 }),
    ).toBeNull();
    expect(
      parseTimerCommand('timer_set_duration', { ...target, seconds: 0 }),
    ).toBeNull();
    expect(parseTimerCommand('timer_set_duration', null)).toBeNull();
  });
});
