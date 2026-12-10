import {
  applyMedicalCommand,
  applyTimerCommand,
  deadlineOf,
  expireIfDue,
  nextTimerRound,
  parseMedicalCommand,
  parseTimerCommand,
  remainingSeconds,
  withAutoBreak,
} from './timers.service';
import { newMatchRecords, newMedical, newRoundTimer } from './matches.utils';
import type { IDayPackageMatch } from '@org/messaging/scoring-competition.contract';
import type {
  IMedicalChange,
  IRoundTimer,
  MedicalCommand,
  TimerCommand,
} from './types/matches.types';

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

describe('ném ngã (takedown)', () => {
  it('bắt đầu luôn đếm lại từ 0, không đụng đồng hồ chính; dừng giữ số giây đã chạy; đặt lại về 0', () => {
    const started = apply(running(), { type: 'takedown_start' }, T0);
    expect(started.message).toBe('Bắt đầu takedown 20 giây');
    expect(started.timer.status).toBe('RUNNING');
    expect(started.timer.takedown).toMatchObject({
      isRunning: true,
      accumulated: 0,
      lastStartedAt: T0,
    });
    const stoppedAt7 = apply(
      started.timer,
      { type: 'takedown_stop' },
      T0 + 7_000,
    );
    expect(stoppedAt7.timer.takedown).toMatchObject({
      isRunning: false,
      accumulated: 7,
      lastStartedAt: null,
    });
    // Bấm lại thì đếm lại từ 0 (không có lệnh tiếp tục).
    const restarted = apply(
      stoppedAt7.timer,
      { type: 'takedown_start' },
      T0 + 9_000,
    );
    expect(restarted.timer.takedown.accumulated).toBe(0);
    const reset = apply(
      restarted.timer,
      { type: 'takedown_reset' },
      T0 + 10_000,
    );
    expect(reset.timer.takedown).toMatchObject({
      isRunning: false,
      accumulated: 0,
    });
  });

  it('hiệp đã hết giờ: không bắt đầu được; dừng, đặt lại khi không có gì thay đổi → null', () => {
    const stopped = { ...newRoundTimer(1, 180), status: 'STOPPED' as const };
    expect(applyTimerCommand(stopped, { type: 'takedown_start' }, T0)).toEqual({
      reject: 'CLOCK_STOPPED',
    });
    expect(
      applyTimerCommand(stopped, { type: 'takedown_stop' }, T0),
    ).toBeNull();
    expect(
      applyTimerCommand(stopped, { type: 'takedown_reset' }, T0),
    ).toBeNull();
  });

  it('hết 20 giây: expireIfDue đặt lại takedown, đồng hồ chính giữ nguyên', () => {
    const started = apply(running(), { type: 'takedown_start' }, T0).timer;
    expect(expireIfDue(started, T0 + 19_999)).toBeNull();
    const expired = expireIfDue(started, T0 + 20_000);
    expect(expired?.message).toBe('Hết 20 giây takedown');
    expect(expired?.roundEndedAt).toBeUndefined();
    expect(expired?.timer.takedown).toMatchObject({
      isRunning: false,
      accumulated: 0,
    });
    expect(expired?.timer.status).toBe('RUNNING');
  });

  it('hết hiệp chính khi takedown đang chạy: takedown bị đặt lại cùng lúc', () => {
    const timer = apply(
      running(),
      { type: 'takedown_start' },
      T0 + 170_000,
    ).timer;
    const expired = expireIfDue(timer, T0 + 180_000);
    expect(expired?.message).toBe('Hết giờ hiệp 1');
    expect(expired?.timer.takedown.isRunning).toBe(false);
  });
});

describe('nghỉ giữa hiệp (break)', () => {
  it('bắt đầu: chạy, hiện popup, xoá số đứng; đang bấm lại thì đếm lại từ đầu', () => {
    const started = apply(newRoundTimer(2, 180), { type: 'break_start' }, T0);
    expect(started.timer.breakTimer).toEqual({
      isRunning: true,
      durationSeconds: 60,
      lastStartedAt: T0,
      visible: true,
      frozenRemaining: null,
    });
    const restarted = apply(
      started.timer,
      { type: 'break_start' },
      T0 + 30_000,
    );
    expect(restarted.timer.breakTimer.lastStartedAt).toBe(T0 + 30_000);
  });

  it('đồng hồ chính đang chạy → CLOCK_RUNNING', () => {
    expect(applyTimerCommand(running(), { type: 'break_start' }, T0)).toEqual({
      reject: 'CLOCK_RUNNING',
    });
  });

  it('dừng: giữ popup, ghi số giây còn lại; chưa chạy thì không đổi; đóng chỉ ẩn popup, không dừng đếm', () => {
    const started = apply(newRoundTimer(2, 180), { type: 'break_start' }, T0);
    const stopped = apply(started.timer, { type: 'break_stop' }, T0 + 15_000);
    expect(stopped.timer.breakTimer).toMatchObject({
      isRunning: false,
      visible: true,
      frozenRemaining: 45,
      lastStartedAt: null,
    });
    expect(
      applyTimerCommand(stopped.timer, { type: 'break_stop' }, T0 + 20_000),
    ).toBeNull();
    const closedWhileRunning = apply(
      started.timer,
      { type: 'break_close' },
      T0 + 5_000,
    );
    expect(closedWhileRunning.timer.breakTimer).toMatchObject({
      isRunning: true,
      visible: false,
    });
    expect(
      applyTimerCommand(
        closedWhileRunning.timer,
        { type: 'break_close' },
        T0 + 6_000,
      ),
    ).toBeNull();
  });

  it('dừng trong 5 giây chờ nghỉ tự chạy: số đứng ở đủ thời lượng', () => {
    const waiting = withAutoBreak(newRoundTimer(2, 180), T0 + 5_000);
    const stopped = apply(waiting, { type: 'break_stop' }, T0);
    expect(stopped.timer.breakTimer.frozenRemaining).toBe(60);
  });

  it('đổi thời lượng: sàn 0; đang chạy thì mốc hết giờ dời theo; đang đứng số thì số đứng dời cùng', () => {
    const started = apply(newRoundTimer(2, 180), { type: 'break_start' }, T0);
    const longer = apply(
      started.timer,
      { type: 'break_adjust', seconds: 10 },
      T0 + 1_000,
    );
    expect(longer.timer.breakTimer.durationSeconds).toBe(70);
    expect(deadlineOf(longer.timer)).toBe(T0 + 70_000);
    const floor = apply(
      started.timer,
      { type: 'break_adjust', seconds: -600 },
      T0 + 1_000,
    );
    expect(floor.timer.breakTimer.durationSeconds).toBe(0);
    const stopped = apply(started.timer, { type: 'break_stop' }, T0 + 20_000);
    const shifted = apply(
      stopped.timer,
      { type: 'break_adjust', seconds: -50 },
      T0 + 21_000,
    );
    expect(shifted.timer.breakTimer).toMatchObject({
      durationSeconds: 10,
      frozenRemaining: 0,
    });
  });

  it('bắt đầu đồng hồ chính thì tắt nghỉ đang chạy hoặc đang hiện', () => {
    const waiting = withAutoBreak(newRoundTimer(2, 180), T0 + 5_000);
    const started = apply(waiting, { type: 'timer_start' }, T0 + 1_000);
    expect(started.timer.status).toBe('RUNNING');
    expect(started.timer.breakTimer).toMatchObject({
      isRunning: false,
      visible: false,
      frozenRemaining: null,
      lastStartedAt: null,
    });
  });

  it('hết giờ nghỉ: dừng và đóng popup, đồng hồ chính vẫn IDLE', () => {
    const started = apply(newRoundTimer(2, 180), { type: 'break_start' }, T0);
    expect(expireIfDue(started.timer, T0 + 59_999)).toBeNull();
    const expired = expireIfDue(started.timer, T0 + 60_000);
    expect(expired?.message).toBe('Hết giờ nghỉ');
    expect(expired?.timer.status).toBe('IDLE');
    expect(expired?.timer.breakTimer).toMatchObject({
      isRunning: false,
      visible: false,
    });
  });

  it('nghỉ tự chạy bắt đầu ở tương lai: chưa hết giờ trước mốc bắt đầu + 60 giây', () => {
    const waiting = withAutoBreak(newRoundTimer(2, 180), T0 + 5_000);
    expect(deadlineOf(waiting)).toBe(T0 + 65_000);
    expect(expireIfDue(waiting, T0 + 64_999)).toBeNull();
    expect(expireIfDue(waiting, T0 + 65_000)?.message).toBe('Hết giờ nghỉ');
  });
});

describe('deadlineOf', () => {
  it('lấy mốc sớm nhất của đồng hồ chính, takedown, nghỉ; không đồng hồ nào chạy → null', () => {
    expect(deadlineOf(newRoundTimer(1, 180))).toBeNull();
    expect(deadlineOf(running())).toBe(T0 + 180_000);
    const withTakedown = apply(
      running(),
      { type: 'takedown_start' },
      T0 + 10_000,
    ).timer;
    expect(deadlineOf(withTakedown)).toBe(T0 + 30_000);
    const nearEnd = apply(running(170), { type: 'takedown_start' }, T0).timer;
    expect(deadlineOf(nearEnd)).toBe(T0 + 10_000);
  });

  it('hết giờ cùng lúc: đồng hồ chính thắng, takedown nằm trong hiệp bị đặt lại', () => {
    const timer = {
      ...apply(running(), { type: 'takedown_start' }, T0).timer,
      breakTimer: withAutoBreak(newRoundTimer(1, 180), T0).breakTimer,
    };
    const expired = expireIfDue(timer, T0 + 500_000);
    expect(expired?.roundEndedAt).toBe(T0 + 180_000);
    expect(expired?.timer.status).toBe('STOPPED');
  });

  it('takedown và nghỉ cùng quá hạn: chốt cả hai trong một lần', () => {
    const timer = {
      ...newRoundTimer(2, 180),
      takedown: {
        durationSeconds: 20,
        accumulated: 0,
        lastStartedAt: T0,
        isRunning: true,
      },
      breakTimer: withAutoBreak(newRoundTimer(2, 180), T0).breakTimer,
    };
    const expired = expireIfDue(timer, T0 + 100_000);
    expect(expired?.message).toBe('Hết 20 giây takedown, Hết giờ nghỉ');
  });
});

// Lệnh y tế phải đổi dữ liệu (không null).
function present(change: IMedicalChange | null): IMedicalChange {
  if (!change) throw new Error('lệnh y tế không đổi gì');
  return change;
}

describe('applyMedicalCommand', () => {
  const med = (
    command: MedicalCommand,
    timer = running(),
    medical = newMedical(),
  ) => applyMedicalCommand(medical, timer, command, T0 + 10_000);

  it('bắt đầu y tế đỏ khi đồng hồ chính chạy: khối chạy, đồng hồ chính PAUSED (gấp 10 giây)', () => {
    const change = med({ type: 'medical_start', corner: 'red' });
    expect(change?.medical.medicalRed).toMatchObject({
      isRunning: true,
      lastStartedAt: T0 + 10_000,
    });
    expect(change?.timer?.status).toBe('PAUSED');
    expect(change?.timer?.mainTimer.accumulated).toBe(10);
    expect(change?.message).toBe('Y tế góc Đỏ: bắt đầu, dừng đồng hồ hiệp 1');
  });

  it('đồng hồ chính không chạy thì không đụng; dừng y tế không chạy lại đồng hồ chính, gấp thời gian vào quỹ', () => {
    const idle = newRoundTimer(1, 180);
    const started = med({ type: 'medical_start', corner: 'blue' }, idle);
    expect(started?.timer).toBeNull();
    const stopped = applyMedicalCommand(
      present(started).medical,
      idle,
      { type: 'medical_stop', corner: 'blue' },
      T0 + 40_000,
    );
    expect(stopped?.timer).toBeNull();
    expect(stopped?.medical.medicalBlue).toMatchObject({
      isRunning: false,
      accumulated: 30,
    });
    // Quỹ cộng dồn qua các lần bấm.
    const again = applyMedicalCommand(
      present(stopped).medical,
      idle,
      { type: 'medical_start', corner: 'blue' },
      T0 + 50_000,
    );
    expect(again?.medical.medicalBlue.accumulated).toBe(30);
  });

  it('cả hai góc: đang chạy bấm lại không đổi; dừng rồi bấm lại đếm từ đầu, không có accumulated', () => {
    const idle = newRoundTimer(1, 180);
    const first = present(med({ type: 'medical_start', corner: 'both' }, idle));
    expect(
      applyMedicalCommand(
        first.medical,
        idle,
        { type: 'medical_start', corner: 'both' },
        T0 + 30_000,
      ),
    ).toBeNull();
    const stopped = present(
      applyMedicalCommand(
        first.medical,
        idle,
        { type: 'medical_stop', corner: 'both' },
        T0 + 40_000,
      ),
    );
    expect(stopped.medical.medicalBoth).toEqual({
      durationSeconds: 180,
      lastStartedAt: null,
      isRunning: false,
    });
    const again = applyMedicalCommand(
      stopped.medical,
      idle,
      { type: 'medical_start', corner: 'both' },
      T0 + 50_000,
    );
    expect(again?.medical.medicalBoth.lastStartedAt).toBe(T0 + 50_000);
  });

  it('không đổi gì → null: dừng khối không chạy, bắt đầu khối đỏ đã chạy khi đồng hồ chính đứng', () => {
    const idle = newRoundTimer(1, 180);
    expect(med({ type: 'medical_stop', corner: 'red' }, idle)).toBeNull();
    expect(med({ type: 'medical_stop', corner: 'both' }, idle)).toBeNull();
    const started = present(
      med({ type: 'medical_start', corner: 'red' }, idle),
    );
    expect(
      applyMedicalCommand(
        started.medical,
        idle,
        { type: 'medical_start', corner: 'red' },
        T0 + 20_000,
      ),
    ).toBeNull();
  });

  it('lệnh bắt đầu trùng khi đỏ đang y tế mà bàn đã cho đồng hồ chính chạy lại: không dừng đồng hồ chính', () => {
    const started = present(med({ type: 'medical_start', corner: 'red' }));
    // Bàn bấm chạy lại đồng hồ chính trong lúc y tế đỏ vẫn chạy; lệnh start đỏ trễ (Tablet) tới sau.
    expect(
      applyMedicalCommand(
        started.medical,
        running(),
        { type: 'medical_start', corner: 'red' },
        T0 + 20_000,
      ),
    ).toBeNull();
  });

  it('đổi quỹ: sàn 0, không tự dừng khi quỹ về 0', () => {
    const less = med({ type: 'medical_adjust', corner: 'red', seconds: -1 });
    expect(less?.medical.medicalRed.durationSeconds).toBe(179);
    const floor = med({
      type: 'medical_adjust',
      corner: 'blue',
      seconds: -600,
    });
    expect(floor?.medical.medicalBlue.durationSeconds).toBe(0);
    expect(floor?.timer).toBeNull();
  });
});

describe('parse lệnh đồng hồ phụ', () => {
  const target = { matchId: 21, round: 1 };

  it('takedown và break cần đích {matchId, round}; break_adjust nguyên, khác 0, tối đa ±600', () => {
    expect(parseTimerCommand('takedown_start', target)).toEqual({
      target,
      command: { type: 'takedown_start' },
    });
    expect(parseTimerCommand('break_close', { matchId: 21 })).toBeNull();
    expect(
      parseTimerCommand('break_adjust', { ...target, seconds: -600 }),
    ).toEqual({ target, command: { type: 'break_adjust', seconds: -600 } });
    for (const seconds of [0, 601, -601, 1.5, '5'])
      expect(
        parseTimerCommand('break_adjust', { ...target, seconds }),
      ).toBeNull();
    expect(parseTimerCommand('break_adjust', target)).toBeNull();
  });

  it('y tế cần corner đỏ | xanh | cả hai; adjust chỉ đỏ hoặc xanh, giây hợp lệ', () => {
    expect(parseMedicalCommand('medical_start', { corner: 'both' })).toEqual({
      type: 'medical_start',
      corner: 'both',
    });
    expect(parseMedicalCommand('medical_stop', { corner: 'green' })).toBeNull();
    expect(parseMedicalCommand('medical_stop', {})).toBeNull();
    expect(
      parseMedicalCommand('medical_adjust', { corner: 'red', seconds: 1 }),
    ).toEqual({ type: 'medical_adjust', corner: 'red', seconds: 1 });
    expect(
      parseMedicalCommand('medical_adjust', { corner: 'both', seconds: 1 }),
    ).toBeNull();
    expect(
      parseMedicalCommand('medical_adjust', { corner: 'blue', seconds: 0 }),
    ).toBeNull();
    expect(
      parseMedicalCommand('medical_adjust', { corner: 'blue', seconds: 601 }),
    ).toBeNull();
    expect(
      parseMedicalCommand('medical_adjust', { corner: 'blue' }),
    ).toBeNull();
  });
});
