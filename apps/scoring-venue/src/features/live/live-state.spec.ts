import type {
  IDayPackage,
  IDayPackageMatch,
} from '@org/messaging/scoring-competition.contract';
import { defaultSheet } from './score-sheet';
import {
  canOpen,
  detailToHash,
  hashToDetail,
  newMatchRecords,
  openCommand,
  toLiveView,
} from './live-state';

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
    const records = newMatchRecords(match, new Date(2026, 11, 9, 9, 5, 7));
    expect(records.detail).toEqual({
      status: 'LIVE',
      current_round: 1,
      timer_round: 1,
      max_round: 2,
      has_ot: false,
      ot_round: null,
      judges: [],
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
  it('đi một vòng HASH chuỗi vẫn giữ nguyên detail; HASH rỗng là chưa có trận', () => {
    const { detail } = newMatchRecords(match, new Date());
    expect(hashToDetail(detailToHash(detail))).toEqual(detail);
    expect(hashToDetail({})).toBeNull();
  });
});

describe('toLiveView', () => {
  it('đồng hồ đang chạy: rem = durationSeconds − accumulated, t0 = lastStartedAt', () => {
    const records = newMatchRecords(match, new Date(2026, 11, 9, 9, 5, 7));
    records.timer = {
      ...records.timer,
      status: 'RUNNING',
      mainTimer: {
        durationSeconds: 180,
        lastStartedAt: 1_000_000,
        accumulated: 30,
      },
    };
    expect(toLiveView(records, new Set())).toMatchObject({
      matchId: '21',
      roundCount: 2,
      base: 180,
      rem: 150,
      status: 'RUNNING',
      t0: 1_000_000,
      round: 1,
      ot: false,
      rounds: { 1: {} },
      logs: [['09:05:07', 'Trọng tài chính', '—', 'Vào chấm trận #4']],
    });
  });

  it('ghế J1–J3 luôn đủ: ghế có người hiện tên (chưa chọn tên thì "Giám định J2"), online theo socket; phiếu theo ghế', () => {
    const records = newMatchRecords(match, new Date());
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
    const view = toLiveView(records, new Set(['ju_T_10_aaaa0002']));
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
