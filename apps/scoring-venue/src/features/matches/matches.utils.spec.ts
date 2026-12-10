import type {
  IDayPackage,
  IDayPackageMatch,
} from '@org/messaging/scoring-competition.contract';
import {
  canOpen,
  defaultSheet,
  detailToHash,
  hashToDetail,
  newMatchRecords,
  newMedical,
  newRoundTimer,
  openCommand,
  parseMedical,
  parseRoundTimer,
  settleRoundTimer,
  stopAllMedical,
  toMatchView,
} from './matches.utils';

const match: IDayPackageMatch = {
  id: 21,
  bout: 4,
  category_name: 'Nam -69kg',
  round_label: 'Vòng 3',
  status: 'SCHEDULED',
  round_count: 2,
  round_seconds: 180,
  red: { name: 'Lê Minh Hiếu', club: 'CLB A', known: true },
  blue: { name: 'Đặng Thanh Trung', club: 'CLB B', known: true },
};

describe('newMatchRecords', () => {
  it('hiệp 1, đồng hồ IDLE đủ giờ hiệp, chưa ghế nào, nhật ký một dòng', () => {
    const records = newMatchRecords(
      match,
      new Date(2026, 11, 9, 9, 5, 7),
      'open-a',
    );
    expect(records.detail).toEqual({
      status: 'LIVE',
      current_round: 1,
      timer_round: 1,
      max_round: 2,
      has_ot: false,
      ot_round: null,
      judges: [],
      open_id: 'open-a',
      result: null,
    });
    expect(records.timer).toMatchObject({
      status: 'IDLE',
      round: 1,
      mainTimer: { durationSeconds: 180, lastStartedAt: null, accumulated: 0 },
    });
    expect(records.audit).toEqual([
      {
        at: '09:05:07',
        actor: 'Trọng tài chính',
        pos: '—',
        message: 'Vào chấm trận #4',
      },
    ]);
  });
});

describe('detailToHash / hashToDetail', () => {
  it('đi một vòng HASH chuỗi vẫn giữ nguyên detail (cả kết quả trận); HASH rỗng là chưa có trận', () => {
    const { detail } = newMatchRecords(match, new Date(), 'open-a');
    expect(hashToDetail(detailToHash(detail))).toEqual(detail);
    const ended = {
      ...detail,
      status: 'ENDED' as const,
      ot_round: 3,
      result: {
        win_corner: 'RED' as const,
        result_type: 'KO' as const,
        finish_round: 2,
        finish_time: '1:45',
        win_method_desc: null,
      },
    };
    expect(hashToDetail(detailToHash(ended))).toEqual(ended);
    expect(hashToDetail({})).toBeNull();
  });
});

describe('toMatchView', () => {
  it('đồng hồ đang chạy: rem = durationSeconds − accumulated, t0 = lastStartedAt', () => {
    const records = newMatchRecords(
      match,
      new Date(2026, 11, 9, 9, 5, 7),
      'open-a',
    );
    records.timer = {
      ...records.timer,
      status: 'RUNNING',
      mainTimer: {
        durationSeconds: 180,
        lastStartedAt: 1_000_000,
        accumulated: 30,
      },
    };
    expect(toMatchView(records, new Set())).toMatchObject({
      matchId: '21',
      roundCount: 2,
      base: 180,
      rem: 150,
      status: 'RUNNING',
      t0: 1_000_000,
      round: 1,
      timerRound: 1,
      ot: false,
      rounds: { 1: {} },
      logs: [['09:05:07', 'Trọng tài chính', '—', 'Vào chấm trận #4']],
    });
  });

  it('ghế J1–J3 luôn đủ: ghế có người hiện tên (chưa chọn tên thì "Giám định J2"), online theo socket; phiếu theo ghế', () => {
    const records = newMatchRecords(match, new Date(), 'open-a');
    records.detail.judges = [
      { judgeId: 'ju_T_10_aaaa0002', position: 2, pin: '123456', name: '' },
    ];
    records.sheets = {
      1: {
        ju_T_10_aaaa0002: {
          ...defaultSheet(),
          red_takedown: '2',
          red_finish_type: 'TKO',
          submitted: 'true',
        },
      },
    };
    const view = toMatchView(records, new Set(['ju_T_10_aaaa0002']));
    expect(view.judges).toEqual([
      { pos: 'J1', name: '', online: false },
      { pos: 'J2', name: 'Giám định J2', online: true },
      { pos: 'J3', name: '', online: false },
    ]);
    expect(view.rounds[1].J2).toMatchObject({
      red: { td: 2, fin: 'TKO' },
      state: 'sent',
    });
  });

  it('hiệp đã duyệt lấy từ score:live: ghế được duyệt có điểm thắng đã chốt, ghế bị bỏ qua là "skipped", hiệp phụ có khóa "OT"', () => {
    const records = newMatchRecords(match, new Date(), 'open-a');
    records.detail = {
      ...records.detail,
      current_round: 3,
      timer_round: 3,
      has_ot: true,
      ot_round: 3,
      judges: [
        { judgeId: 'ju_T_10_aaaa0001', position: 1, pin: '1', name: 'An' },
      ],
    };
    // J3 đã bị gỡ khỏi ghế sau khi hiệp 1 được duyệt: điểm của J3 vẫn hiện.
    records.live = {
      1: {
        round: 1,
        isPublic: false,
        confirmed: true,
        judges: {
          ju_T_10_aaaa0003: {
            position: 3,
            name: 'Bình',
            red_takedown: '3',
            red_winning_score: '8',
            blue_winning_score: '10',
          },
        },
        skipped: {
          ju_T_10_aaaa0001: { position: 1, name: 'An', red_takedown: '0' },
        },
      },
    };
    records.sheets = {
      3: {
        ju_T_10_aaaa0001: { ...defaultSheet(), submitted: 'true' },
      },
    };
    const view = toMatchView(records, new Set());
    expect(Object.keys(view.rounds)).toEqual(['1', '2', 'OT']);
    expect(view.rounds[1]).toEqual({
      display: true,
      J3: expect.objectContaining({
        state: 'approved',
        red: expect.objectContaining({ td: 3 }),
        win: { red: 8, blue: 10 },
      }),
      J1: expect.objectContaining({ state: 'skipped' }),
    });
    expect(view.rounds[1].J1?.win).toBeUndefined();
    expect(view.rounds.OT.J1?.state).toBe('sent');
    expect(view).toMatchObject({ round: 3, timerRound: 3, ot: true });
  });
});

describe('openCommand', () => {
  it('body đúng OpenMatchDto của writer: openId + thông tin trận từ gói ngày', () => {
    const dayPackage = { event_id: 10 } as IDayPackage;
    expect(openCommand(dayPackage, match, 'open-1')).toEqual({
      kind: 'open',
      matchId: 21,
      body: {
        openId: 'open-1',
        match: {
          eventId: 10,
          bout: 4,
          category: 'Nam -69kg',
          round: 'Vòng 3',
          red: { name: 'Lê Minh Hiếu', club: 'CLB A' },
          blue: { name: 'Đặng Thanh Trung', club: 'CLB B' },
        },
      },
    });
  });
});

describe('canOpen', () => {
  it('chỉ trận chờ đấu hoặc đang đấu dở, đủ hai góc', () => {
    expect(canOpen(match)).toBe(true);
    expect(canOpen({ ...match, status: 'FIGHTING' })).toBe(true);
    expect(canOpen({ ...match, status: 'FINISHED' })).toBe(false);
    expect(canOpen({ ...match, status: 'BYE' })).toBe(false);
    expect(
      canOpen({ ...match, red: { name: '', club: '', known: false } }),
    ).toBe(false);
  });
});

describe('toMatchView: đồng hồ phụ', () => {
  it('nghỉ giữa hiệp: t0 là mốc bắt đầu (có thể ở tương lai), shown theo visible, frozen theo frozenRemaining', () => {
    const records = newMatchRecords(match, new Date(), 'open-a');
    records.timer = {
      ...records.timer,
      breakTimer: {
        isRunning: true,
        durationSeconds: 60,
        lastStartedAt: 2_000_000,
        visible: true,
        frozenRemaining: null,
      },
    };
    expect(toMatchView(records, new Set()).brk).toEqual({
      on: true,
      base: 60,
      t0: 2_000_000,
      rem: 60,
      shown: true,
      frozen: null,
    });
    records.timer = {
      ...records.timer,
      breakTimer: {
        isRunning: false,
        durationSeconds: 60,
        lastStartedAt: null,
        visible: true,
        frozenRemaining: 42,
      },
    };
    expect(toMatchView(records, new Set()).brk).toMatchObject({
      on: false,
      t0: null,
      shown: true,
      frozen: 42,
    });
  });

  it('takedown: rem = base − accumulated, t0 chỉ khi đang chạy; y tế đủ đỏ, xanh, cả hai kèm base', () => {
    const records = newMatchRecords(match, new Date(), 'open-a');
    records.timer = {
      ...records.timer,
      takedown: {
        durationSeconds: 20,
        accumulated: 7,
        lastStartedAt: null,
        isRunning: false,
      },
    };
    records.medical = {
      ...newMedical(),
      medicalRed: {
        durationSeconds: 180,
        accumulated: 30,
        lastStartedAt: 3_000_000,
        isRunning: true,
      },
    };
    const view = toMatchView(records, new Set());
    expect(view.td).toEqual({ on: false, base: 20, t0: null, rem: 13 });
    expect(view.med).toEqual({
      red: { base: 180, used: 30, on: true, t0: 3_000_000 },
      blue: { base: 180, used: 0, on: false, t0: null },
      both: { base: 180, on: false, t0: null },
    });
  });
});

describe('parseRoundTimer / parseMedical (dữ liệu Redis cũ)', () => {
  it('đồng hồ hiệp thiếu visible, frozenRemaining: mặc định ẩn, không đứng số; đủ field thì giữ nguyên', () => {
    const { breakTimer, ...rest } = newRoundTimer(1, 180);
    const legacy = {
      ...rest,
      breakTimer: {
        isRunning: true,
        durationSeconds: 60,
        lastStartedAt: 5,
      },
    };
    expect(parseRoundTimer(JSON.stringify(legacy)).breakTimer).toEqual({
      isRunning: true,
      durationSeconds: 60,
      lastStartedAt: 5,
      visible: false,
      frozenRemaining: null,
    });
    const full = { ...breakTimer, visible: true, frozenRemaining: 12 };
    expect(
      parseRoundTimer(JSON.stringify({ ...rest, breakTimer: full })).breakTimer,
    ).toEqual(full);
  });

  it('y tế thiếu medicalBoth: dựng khối cả hai 180 giây chưa chạy', () => {
    const { medicalBoth, ...legacy } = newMedical();
    expect(parseMedical(JSON.stringify(legacy)).medicalBoth).toEqual(
      medicalBoth,
    );
    expect(medicalBoth).toEqual({
      durationSeconds: 180,
      lastStartedAt: null,
      isRunning: false,
    });
  });
});

describe('settleRoundTimer / stopAllMedical', () => {
  it('chốt hiệp: đồng hồ chính đang chạy thì tạm dừng, takedown về 0, nghỉ đóng', () => {
    const timer = {
      ...newRoundTimer(1, 180),
      status: 'RUNNING' as const,
      mainTimer: { durationSeconds: 180, lastStartedAt: 1_000, accumulated: 0 },
      takedown: {
        durationSeconds: 20,
        accumulated: 0,
        lastStartedAt: 1_000,
        isRunning: true,
      },
      breakTimer: {
        isRunning: true,
        durationSeconds: 60,
        lastStartedAt: 1_000,
        visible: true,
        frozenRemaining: null,
      },
    };
    const settled = settleRoundTimer(timer, 11_000);
    expect(settled.status).toBe('PAUSED');
    expect(settled.mainTimer).toMatchObject({
      lastStartedAt: null,
      accumulated: 10,
    });
    expect(settled.takedown).toMatchObject({
      isRunning: false,
      accumulated: 0,
    });
    expect(settled.breakTimer).toMatchObject({
      isRunning: false,
      visible: false,
    });
  });

  it('dừng mọi khối y tế đang chạy (đỏ, xanh gấp thời gian; cả hai chỉ dừng); không khối nào chạy → null', () => {
    expect(stopAllMedical(newMedical(), 5_000)).toBeNull();
    const medical = {
      medicalRed: {
        durationSeconds: 180,
        accumulated: 0,
        lastStartedAt: 1_000,
        isRunning: true,
      },
      medicalBlue: newMedical().medicalBlue,
      medicalBoth: {
        durationSeconds: 180,
        lastStartedAt: 2_000,
        isRunning: true,
      },
    };
    expect(stopAllMedical(medical, 6_000)).toEqual({
      medicalRed: {
        durationSeconds: 180,
        accumulated: 5,
        lastStartedAt: null,
        isRunning: false,
      },
      medicalBlue: newMedical().medicalBlue,
      medicalBoth: {
        durationSeconds: 180,
        lastStartedAt: null,
        isRunning: false,
      },
    });
  });
});
