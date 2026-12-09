import type {
  IDayPackage,
  IDayPackageMatch,
} from '@org/messaging/scoring-competition.contract';
import { blankLiveState, canOpen, openCommand } from './live-state';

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

describe('blankLiveState', () => {
  it('đồng hồ đủ giờ hiệp, hiệp 1, J1–J3 trống, không điểm, nhật ký một dòng', () => {
    const state = blankLiveState(match, new Date(2026, 11, 9, 9, 5, 7));
    expect(state).toMatchObject({
      matchId: '21',
      roundCount: 2,
      base: 180,
      rem: 180,
      status: 'IDLE',
      t0: null,
      round: 1,
      ot: false,
      pending: [],
      rounds: { 1: {} },
      med: { red: { used: 0 }, blue: { used: 0 } },
    });
    expect(state.judges).toEqual([
      { pos: 'J1', name: '', online: false },
      { pos: 'J2', name: '', online: false },
      { pos: 'J3', name: '', online: false },
    ]);
    expect(state.logs).toEqual([
      ['09:05:07', 'Trọng tài chính', '—', 'Vào chấm trận #4'],
    ]);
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
