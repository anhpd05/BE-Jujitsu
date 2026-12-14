import type {
  IDayPackage,
  IDayPackageMatch,
  ScoringMatchStatus,
} from '@org/messaging/scoring-competition.contract';
import {
  findDayOfMatch,
  findMatch,
  findNextPackageMatch,
  findPackageMatch,
  markEnded,
  nextInQueue,
  toMatCards,
  toVenueContext,
} from './day-package.mapper';
import type { IEventPackage } from './event-package.types';

// Trận nhỏ đủ trường gói ngày; góc đỏ có thể chưa biết người để kiểm state 'tbd'.
function buildMatch(
  id: number,
  status: ScoringMatchStatus,
  redKnown = true,
): IDayPackageMatch {
  return {
    id,
    bout: id * 10,
    category_name: 'Nam 62kg',
    round_label: 'Tứ kết',
    status,
    round_count: 2,
    round_seconds: 180,
    red: { name: redKnown ? `Đỏ ${id}` : '', club: 'CLB A', known: redKnown },
    blue: { name: `Xanh ${id}`, club: 'CLB B', known: true },
  };
}

// Sàn 1: 7 trận bắt đầu 14:30, có trận đang đấu ở giữa hàng. Sàn 2: chỉ còn trận chờ đấu.
function buildDayPackage(): IDayPackage {
  return {
    event_id: 10,
    event_name: 'Giải thử',
    day: 2,
    date: '2026-12-10',
    published_at: '2026-12-09T10:00:00.000Z',
    slots: [
      {
        id: 5,
        name: 'Sàn 1',
        start_time: '14:30',
        started: true,
        matches: [
          buildMatch(1, 'FINISHED'),
          buildMatch(2, 'SCHEDULED'),
          buildMatch(3, 'FIGHTING'),
          buildMatch(4, 'FINISHED'),
          buildMatch(5, 'SCHEDULED'),
          buildMatch(6, 'BYE'),
          buildMatch(7, 'SCHEDULED', false),
        ],
      },
      {
        id: 6,
        name: 'Sàn 2',
        start_time: '08:00',
        started: false,
        matches: [buildMatch(8, 'SCHEDULED'), buildMatch(9, 'SCHEDULED')],
      },
    ],
  };
}

describe('toMatCards', () => {
  it('chưa mở trận: đếm total/done/waiting, khung giờ 14:30 + 7 trận × 15 phút, live false', () => {
    const [mat] = toMatCards(buildDayPackage(), null);
    expect(mat).toMatchObject({
      slotId: '5',
      name: 'Sàn 1',
      timeRange: '14:30 – 16:15',
      total: 7,
      done: 2,
      waiting: 3,
      live: false,
      timeline: { name: 'Sàn 1', start: 870, count: 7, pace: 15, started: 4 },
    });
  });

  it('trận laptop đang chấm: hiện trên thẻ, live true, rời hàng chờ', () => {
    const [mat] = toMatCards(buildDayPackage(), 5);
    expect(mat).toMatchObject({ live: true, waiting: 2 });
    expect(mat.next?.id).toBe('5');
    expect(mat.timeline.started).toBe(5);
  });

  it('trận đang chấm ở sàn khác: sàn này không live', () => {
    const [, mat] = toMatCards(buildDayPackage(), 5);
    expect(mat.live).toBe(false);
    expect(mat.next?.id).toBe('8');
  });

  it('chưa mở trận: next ưu tiên trận đang đấu dở trên cloud dù có trận chờ đấu đứng trước', () => {
    const [mat] = toMatCards(buildDayPackage(), null);
    expect(mat.next).toMatchObject({ id: '3', bout: 30, walkover: false });
  });

  it('sàn đã đấu hết: next null', () => {
    const dayPackage = buildDayPackage();
    dayPackage.slots[1].matches = [buildMatch(8, 'FINISHED')];
    expect(toMatCards(dayPackage, null)[1].next).toBeNull();
  });

  it('trận đang chấm đã ghi kết quả trên laptop: thẻ không còn live, hiện trận chờ đấu kế để vào chấm', () => {
    const [mat] = toMatCards(markEnded(buildDayPackage(), new Set([3])), 3);
    expect(mat).toMatchObject({ live: false, done: 3, waiting: 3 });
    expect(mat.next?.id).toBe('2');
  });
});

describe('findMatch', () => {
  it('đổi sang MatchDTO: id chuỗi, giờ dự kiến theo vị trí, góc chưa biết người là tbd', () => {
    const match = findMatch(buildDayPackage(), 7);
    expect(match).toMatchObject({
      id: '7',
      eventId: '10',
      categoryName: 'Nam 62kg',
      roundLabel: 'Tứ kết',
      status: 'SCHEDULED',
      bye: false,
      day: 2,
      date: '2026-12-10',
      slotId: '5',
      slotName: 'Sàn 1',
      time: '16:00',
      queuePosition: 7,
    });
    expect(match?.red).toEqual({
      name: '',
      unit: 'CLB A',
      unitShort: 'CLB A',
      unitId: null,
      year: '',
      known: false,
      state: 'tbd',
    });
    expect(match?.blue.state).toBe('');
  });

  it('trận BYE thì bye true', () => {
    expect(findMatch(buildDayPackage(), 6)?.bye).toBe(true);
  });

  it('id không có trong gói → null', () => {
    expect(findMatch(buildDayPackage(), 999)).toBeNull();
  });
});

describe('nextInQueue', () => {
  it('bỏ qua trận đã đấu, BYE và chính nó; lấy trận chờ đấu kế sau', () => {
    expect(nextInQueue(buildDayPackage(), 3)?.id).toBe('5');
  });

  it('bỏ qua trận chưa rõ đủ hai góc (không mở được): sau trận 5 chỉ còn trận 7 chưa rõ đỏ → null', () => {
    expect(nextInQueue(buildDayPackage(), 5)).toBeNull();
    expect(findNextPackageMatch(buildDayPackage(), 5)).toBeNull();
  });

  it('findNextPackageMatch trả trận dạng gói, cùng bộ lọc với nextInQueue', () => {
    expect(findNextPackageMatch(buildDayPackage(), 3)).toMatchObject({
      id: 5,
      round_seconds: 180,
    });
  });

  it('trận chờ đấu chỉ trả trận đứng sau nó, không trả chính nó', () => {
    expect(nextInQueue(buildDayPackage(), 2)?.id).toBe('5');
  });

  it('hết hàng hoặc id không có → null', () => {
    expect(nextInQueue(buildDayPackage(), 7)).toBeNull();
    expect(nextInQueue(buildDayPackage(), 999)).toBeNull();
  });
});

describe('findPackageMatch', () => {
  it('trả trận dạng gói theo id; không có thì null', () => {
    const dayPackage = buildDayPackage();
    expect(findPackageMatch(dayPackage, 9)).toMatchObject({
      id: 9,
      round_seconds: 180,
    });
    expect(findPackageMatch(dayPackage, 99)).toBeNull();
  });
});

describe('findDayOfMatch, toVenueContext', () => {
  // Lịch 2 ngày: ngày 1 sàn id 1 có trận 11; ngày 2 sàn id 2 có trận 21.
  const eventPackage: IEventPackage = {
    event_id: 10,
    event_name: 'Giải thử',
    published_at: null,
    days: [
      {
        day: 1,
        date: '2026-12-09',
        slots: [{ id: 1, matches: [{ id: 11 }] }],
      },
      {
        day: 2,
        date: '2026-12-10',
        slots: [{ id: 2, matches: [{ id: 21 }] }],
      },
    ] as unknown as IDayPackage[],
  };

  it('findDayOfMatch trả gói ngày chứa trận; không có trận thì null', () => {
    expect(findDayOfMatch(eventPackage, 21)?.day).toBe(2);
    expect(findDayOfMatch(eventPackage, 99)).toBeNull();
  });

  it('toVenueContext liệt kê các ngày theo thứ tự trong lịch', () => {
    expect(toVenueContext(eventPackage).days.map((d) => d.day)).toEqual([1, 2]);
  });
});
