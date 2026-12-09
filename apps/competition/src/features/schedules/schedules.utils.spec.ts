import { ConflictException, NotFoundException } from '@nestjs/common';
import type {
  IDayPackageRow,
  IPublicScheduleRow,
} from '../matches/types/matches.types';
import {
  assertStartedSlotsUnchanged,
  buildDayPackage,
  buildPublicSchedule,
  buildScheduleWarnings,
  numberPublishedBouts,
  selectMatchesToPublish,
} from './schedules.utils';
import type {
  IBoutNumberingMatch,
  IBoutNumberingResult,
  IBoutNumberingSlot,
  IDayPackageSlotInput,
  IPublicScheduleSlotInput,
  IPublishCandidate,
  IScheduleBoard,
  IStoredSlot,
  IWarningMatch,
  IWarningSlot,
} from './types/schedules.types';

// Sàn chưa bắt đầu ở ngày `dayNumber`, thứ tự hiển thị mặc định 0.
function slot(
  id: number,
  dayNumber: number,
  fields: Partial<IBoutNumberingSlot> = {},
): IBoutNumberingSlot {
  return { id, dayNumber, displayOrder: 0, started: false, ...fields };
}

// Các trận theo thứ tự trong hàng chờ của sàn; `firstId` là id trận đầu, số trận cũ mặc định null.
function queue(
  slotId: number,
  firstId: number,
  length: number,
  boutNumbers: (number | null)[] = [],
): IBoutNumberingMatch[] {
  return Array.from({ length }, (_, position) => ({
    id: firstId + position,
    slotId,
    queuePosition: position,
    boutNumber: boutNumbers[position] ?? null,
  }));
}

// Số trận mới theo id trận.
function numbersById(
  result: IBoutNumberingResult,
): Record<number, number | null> {
  return Object.fromEntries(result.boutNumbers);
}

describe('numberPublishedBouts', () => {
  it('đánh xen kẽ các sàn cùng ngày: sàn A [a1,a2,a3], sàn B [b1] → a1:1, b1:2, a2:3, a3:4', () => {
    const result = numberPublishedBouts(
      [slot(1, 1), slot(2, 1, { displayOrder: 1 })],
      [...queue(1, 11, 3), ...queue(2, 21, 1)],
    );
    expect(numbersById(result)).toEqual({ 11: 1, 12: 3, 13: 4, 21: 2 });
    expect(result.written).toBe(4);
    expect(result.renumbered).toBe(4);
  });

  it('ngày 2 đánh tiếp sau ngày 1', () => {
    const result = numberPublishedBouts(
      [slot(2, 2), slot(1, 1)],
      [...queue(2, 21, 2), ...queue(1, 11, 2)],
    );
    expect(numbersById(result)).toEqual({ 11: 1, 12: 2, 21: 3, 22: 4 });
  });

  it('trận không có sàn không có số; trước đó có số thì tính vào renumbered', () => {
    const result = numberPublishedBouts(
      [slot(1, 1)],
      [
        ...queue(1, 11, 1, [1]),
        { id: 99, slotId: null, queuePosition: null, boutNumber: 5 },
      ],
    );
    expect(numbersById(result)).toEqual({ 11: 1, 99: null });
    expect(result.written).toBe(1);
    expect(result.renumbered).toBe(1);
  });

  it('thứ tự sàn theo display_order trước id', () => {
    const result = numberPublishedBouts(
      [slot(1, 1, { displayOrder: 2 }), slot(2, 1, { displayOrder: 1 })],
      [...queue(1, 11, 1), ...queue(2, 21, 1)],
    );
    expect(numbersById(result)).toEqual({ 21: 1, 11: 2 });
  });

  it('sàn đã bắt đầu giữ #1–#10; sàn mới cùng ngày nhận #11, #12, không lấy số của sàn đã bắt đầu', () => {
    const numbers = Array.from({ length: 10 }, (_, index) => index + 1);
    const result = numberPublishedBouts(
      [slot(1, 1, { started: true }), slot(2, 1, { displayOrder: 1 })],
      [...queue(1, 101, 10, numbers), ...queue(2, 201, 2)],
    );
    const byId = numbersById(result);
    expect(numbers.map((_, index) => byId[101 + index])).toEqual(numbers);
    expect([byId[201], byId[202]]).toEqual([11, 12]);
    expect(result.renumbered).toBe(2);
  });

  it('số giữ nguyên của sàn đã bắt đầu ngày 2 (#2, #4) bị bỏ qua khi phát số cho ngày 1 và phần còn lại ngày 2', () => {
    const result = numberPublishedBouts(
      [
        slot(1, 1),
        slot(2, 2, { started: true }),
        slot(3, 2, { displayOrder: 1 }),
      ],
      [...queue(1, 11, 4), ...queue(2, 21, 2, [2, 4]), ...queue(3, 31, 2)],
    );
    expect(numbersById(result)).toEqual({
      11: 1,
      12: 3,
      13: 5,
      14: 6,
      21: 2,
      22: 4,
      31: 7,
      32: 8,
    });
  });
});

describe('assertStartedSlotsUnchanged', () => {
  const stored: IStoredSlot = {
    id: 5,
    name: 'Sàn 1',
    dayNumber: 1,
    date: '2026-12-20',
    startTime: '08:00',
    matchMinutes: 6,
    restMinutes: 2,
    delayMinutes: 0,
    maxMatches: 40,
    displayOrder: 0,
    publishedQueue: [101, 102],
    started: true,
  };
  // Bảng gửi lên giữ nguyên sàn đã lưu, có thể sửa từng trường.
  function board(
    changes: Partial<IScheduleBoard['slots'][number]> = {},
    date = '2026-12-20',
  ): IScheduleBoard {
    return {
      days: [{ day: 1, date }],
      slots: [
        {
          id: 5,
          name: 'Sàn 1',
          day: 1,
          start_time: '08:00',
          match_minutes: 6,
          rest_minutes: 2,
          delay_minutes: 0,
          max_matches: 40,
          display_order: 0,
          queue: [101, 102],
          ...changes,
        },
      ],
    };
  }
  const rejects = (sent: IScheduleBoard, slots = [stored]) =>
    expect(() => assertStartedSlotsUnchanged(slots, sent)).toThrow(
      new ConflictException('SLOT_STARTED'),
    );

  it('không đổi gì → không lỗi', () => {
    expect(() => assertStartedSlotsUnchanged([stored], board())).not.toThrow();
  });

  it('chỉ đổi tên sàn đã bắt đầu → không lỗi', () => {
    expect(() =>
      assertStartedSlotsUnchanged([stored], board({ name: 'Sàn A' })),
    ).not.toThrow();
  });

  it('thêm trận vào hàng chờ sàn đã bắt đầu → SLOT_STARTED', () => {
    rejects(board({ queue: [101, 102, 103] }));
  });

  it('đổi thứ tự hàng chờ → SLOT_STARTED', () => {
    rejects(board({ queue: [102, 101] }));
  });

  it('đổi giờ bắt đầu → SLOT_STARTED', () => {
    rejects(board({ start_time: '09:00' }));
  });

  it.each([
    ['day', { day: 2 }],
    ['match_minutes', { match_minutes: 7 }],
    ['rest_minutes', { rest_minutes: 3 }],
    ['delay_minutes', { delay_minutes: 5 }],
    ['max_matches', { max_matches: 41 }],
    ['display_order', { display_order: 1 }],
  ])('đổi %s → SLOT_STARTED', (_, change) => {
    rejects(board(change));
  });

  it('max_matches không gửi, DB null → không lỗi', () => {
    const sent = board();
    delete sent.slots[0].max_matches;
    expect(() =>
      assertStartedSlotsUnchanged([{ ...stored, maxMatches: null }], sent),
    ).not.toThrow();
  });

  it('bỏ sàn khỏi bảng → SLOT_STARTED', () => {
    rejects({ days: [{ day: 1, date: '2026-12-20' }], slots: [] });
  });

  it('đổi ngày lịch của ngày có sàn đã bắt đầu → SLOT_STARTED', () => {
    rejects(board({}, '2026-12-21'));
  });

  it('sàn chưa bắt đầu đổi mọi thứ → không lỗi', () => {
    expect(() =>
      assertStartedSlotsUnchanged([{ ...stored, started: false }], {
        days: [{ day: 2, date: '2026-12-25' }],
        slots: [],
      }),
    ).not.toThrow();
  });
});

describe('selectMatchesToPublish', () => {
  // Sàn 1, 2 ở ngày 1; sàn 3 ở ngày 2.
  const days = new Map([
    [1, 1],
    [2, 1],
    [3, 2],
  ]);
  function candidate(
    id: number,
    published: [number | null, number | null],
    draft: [number | null, number | null],
  ): IPublishCandidate {
    return {
      id,
      slotId: published[0],
      queuePosition: published[1],
      draftSlotId: draft[0],
      draftQueuePosition: draft[1],
      label: `Trận ${id}`,
    };
  }

  it('all: chép mọi nháp, nháp trống thì gỡ khỏi lịch', () => {
    const { changes, warnings } = selectMatchesToPublish(
      [
        candidate(1, [null, null], [1, 0]),
        candidate(2, [1, 0], [null, null]),
        candidate(3, [3, 0], [3, 0]),
      ],
      days,
      'all',
      1,
    );
    expect(Object.fromEntries(changes)).toEqual({
      1: { slotId: 1, queuePosition: 0 },
      2: { slotId: null, queuePosition: null },
    });
    expect(warnings).toEqual([]);
  });

  it('day: chép trận có nháp ở ngày đó, không đụng trận nháp ngày khác', () => {
    const { changes } = selectMatchesToPublish(
      [candidate(1, [null, null], [2, 0]), candidate(2, [null, null], [3, 0])],
      days,
      'day',
      1,
    );
    expect(Object.fromEntries(changes)).toEqual({
      1: { slotId: 2, queuePosition: 0 },
    });
  });

  it('day: trận đã công bố ở ngày khác mà nháp trống → không đụng', () => {
    const { changes } = selectMatchesToPublish(
      [candidate(1, [3, 0], [null, null])],
      days,
      'day',
      1,
    );
    expect(changes.size).toBe(0);
  });

  it('day: trận đã công bố ở ngày đó mà nháp trống → gỡ', () => {
    const { changes } = selectMatchesToPublish(
      [candidate(1, [1, 0], [null, null])],
      days,
      'day',
      1,
    );
    expect(Object.fromEntries(changes)).toEqual({
      1: { slotId: null, queuePosition: null },
    });
  });

  it('day: trận đã công bố ở ngày đó mà nháp ở ngày khác → giữ nguyên, 1 cảnh báo', () => {
    const { changes, warnings } = selectMatchesToPublish(
      [candidate(1, [1, 0], [3, 0])],
      days,
      'day',
      1,
    );
    expect(changes.size).toBe(0);
    expect(warnings).toEqual([
      'Trận 1: đã chuyển sang ngày 2 trong bảng nháp, công bố ngày 2 để chuyển',
    ]);
  });

  it('day: chép làm trùng vị trí với trận đã công bố ở ngày khác → 409 QUEUE_POSITION_CONFLICT', () => {
    expect(() =>
      selectMatchesToPublish(
        [candidate(1, [null, null], [3, 0]), candidate(2, [3, 0], [1, 0])],
        days,
        'day',
        2,
      ),
    ).toThrow(new ConflictException('QUEUE_POSITION_CONFLICT'));
  });
});

describe('buildScheduleWarnings', () => {
  // Sàn 08:00, mỗi trận 6 phút, nghỉ 2 phút: vị trí i bắt đầu 08:00 + 8i.
  function warningSlot(
    id: number,
    queueIds: number[],
    fields: Partial<IWarningSlot> = {},
  ): IWarningSlot {
    return {
      id,
      name: `Sàn ${id}`,
      dayNumber: 1,
      startTime: '08:00',
      matchMinutes: 6,
      restMinutes: 2,
      delayMinutes: 0,
      maxMatches: null,
      queue: queueIds,
      ...fields,
    };
  }
  function match(
    id: number,
    fields: Partial<IWarningMatch> = {},
  ): IWarningMatch {
    return {
      id,
      label: `T${id}`,
      categoryId: 1,
      categoryName: 'Nam 62kg',
      feederMatchIds: [],
      athleteIds: [],
      status: 'SCHEDULED',
      ...fields,
    };
  }
  const final = match(3, { feederMatchIds: [1, 2] });

  it('bảng hợp lệ → không cảnh báo', () => {
    expect(
      buildScheduleWarnings({
        slots: [warningSlot(1, [1, 2, 3])],
        matches: [match(1), match(2), final],
      }),
    ).toEqual([]);
  });

  it('W1: trận nguồn chưa xếp sàn', () => {
    expect(
      buildScheduleWarnings({
        slots: [warningSlot(1, [1, 3])],
        matches: [match(1), match(2), final],
      }),
    ).toEqual([
      'T3: trận nguồn T2 chưa xếp sàn',
      'Nam 62kg: còn 1 trận chưa xếp sàn',
    ]);
  });

  it('W1: trận nguồn xếp ở ngày sau', () => {
    expect(
      buildScheduleWarnings({
        slots: [warningSlot(1, [1, 3]), warningSlot(2, [2], { dayNumber: 2 })],
        matches: [match(1), match(2), final],
      }),
    ).toEqual(['T3: trận nguồn T2 xếp ở ngày sau']);
  });

  it('W1: bắt đầu trước khi trận nguồn kết thúc; trận nguồn đã đấu thì bỏ qua', () => {
    const warnings = buildScheduleWarnings({
      slots: [warningSlot(1, [1, 2]), warningSlot(2, [3])],
      matches: [match(1, { status: 'FINISHED' }), match(2), final],
    });
    expect(warnings).toEqual(['T3: bắt đầu trước khi trận nguồn T2 kết thúc']);
  });

  it('W4: cùng VĐV chồng giờ ở hai sàn cùng ngày, báo một lần mỗi cặp', () => {
    expect(
      buildScheduleWarnings({
        slots: [warningSlot(1, [1]), warningSlot(2, [2])],
        matches: [
          match(1, { athleteIds: [7, 8] }),
          match(2, { athleteIds: [7, 8], categoryId: 2 }),
        ],
      }),
    ).toEqual(['T1 và T2: cùng VĐV, chồng giờ ở Sàn 1 và Sàn 2']);
  });

  it('W5: sàn vượt số trận tối đa và dự kiến kết thúc sau 24:00', () => {
    expect(
      buildScheduleWarnings({
        slots: [warningSlot(1, [1, 2], { maxMatches: 1, startTime: '23:55' })],
        matches: [match(1), match(2)],
      }),
    ).toEqual([
      'Sàn 1 (ngày 1): 2 trận, vượt mức tối đa 1',
      'Sàn 1 (ngày 1): dự kiến kết thúc sau 24:00',
    ]);
  });

  it('W6: một dòng mỗi hạng mục còn trận chưa xếp, bỏ trận đã đấu', () => {
    expect(
      buildScheduleWarnings({
        slots: [],
        matches: [
          match(1),
          match(2),
          match(4, { status: 'FINISHED' }),
          match(5, { categoryId: 2, categoryName: 'Nữ 52kg' }),
        ],
      }),
    ).toEqual([
      'Nam 62kg: còn 2 trận chưa xếp sàn',
      'Nữ 52kg: còn 1 trận chưa xếp sàn',
    ]);
  });
});

// Sàn khi dựng gói ngày: mặc định Sàn 1 ngày 1, 08:00, thứ tự hiển thị 0.
function packageSlot(
  overrides: Partial<IDayPackageSlotInput> = {},
): IDayPackageSlotInput {
  return {
    id: 1,
    name: 'Sàn 1',
    dayNumber: 1,
    date: '2026-12-10',
    startTime: '08:00:00',
    displayOrder: 0,
    ...overrides,
  };
}

// Trận đã công bố ở sàn `slotId`, vị trí `queuePosition`: chờ đấu, 2 hiệp × 180 giây, hai góc đã có người.
function packageRow(
  id: number,
  slotId: number | null,
  queuePosition: number | null,
  status: IDayPackageRow['match']['status'] = 'SCHEDULED',
): IDayPackageRow {
  return {
    slotId,
    queuePosition,
    match: {
      id,
      bout: id,
      category_name: 'Nam 70kg',
      round_label: 'Tứ kết',
      status,
      round_count: 2,
      round_seconds: 180,
      red: { name: 'Đỏ', club: 'CLB A', known: true },
      blue: { name: 'Xanh', club: 'CLB B', known: true },
    },
  };
}

const PACKAGE_EVENT = {
  id: 11,
  name: 'Giải thử',
  schedulePublishedAt: new Date('2026-12-09T01:00:00.000Z'),
};

describe('buildDayPackage', () => {
  it('chỉ lấy sàn của ngày, xếp theo thứ tự hiển thị; giờ bắt đầu bỏ phần giây', () => {
    const result = buildDayPackage({
      event: PACKAGE_EVENT,
      day: 1,
      slots: [
        packageSlot({ id: 1, name: 'Sàn 1', displayOrder: 1 }),
        packageSlot({ id: 2, name: 'Sàn 2', displayOrder: 0 }),
        packageSlot({ id: 3, name: 'Sàn 3', dayNumber: 2 }),
      ],
      rows: [packageRow(10, 1, 0), packageRow(20, 2, 0), packageRow(30, 3, 0)],
    });
    expect(result.slots.map((slot) => slot.name)).toEqual(['Sàn 2', 'Sàn 1']);
    expect(result.slots[0].start_time).toBe('08:00');
    expect(result).toMatchObject({
      event_id: 11,
      day: 1,
      date: '2026-12-10',
      published_at: '2026-12-09T01:00:00.000Z',
    });
  });

  it('trận trong sàn xếp theo vị trí hàng chờ dù mảng vào lộn xộn', () => {
    const result = buildDayPackage({
      event: PACKAGE_EVENT,
      day: 1,
      slots: [packageSlot()],
      rows: [packageRow(12, 1, 2), packageRow(10, 1, 0), packageRow(11, 1, 1)],
    });
    expect(result.slots[0].matches.map((match) => match.id)).toEqual([
      10, 11, 12,
    ]);
  });

  it('sàn có trận đã đấu thì started; sàn chỉ có trận chờ đấu thì chưa', () => {
    const result = buildDayPackage({
      event: PACKAGE_EVENT,
      day: 1,
      slots: [packageSlot({ id: 1 }), packageSlot({ id: 2, displayOrder: 1 })],
      rows: [packageRow(10, 1, 0, 'FINISHED'), packageRow(20, 2, 0)],
    });
    expect(result.slots.map((slot) => slot.started)).toEqual([true, false]);
  });

  it('ngày không có sàn → 404 DAY_NOT_FOUND', () => {
    expect(() =>
      buildDayPackage({
        event: PACKAGE_EVENT,
        day: 3,
        slots: [packageSlot()],
        rows: [packageRow(10, 1, 0)],
      }),
    ).toThrow(new NotFoundException('DAY_NOT_FOUND'));
  });

  it('ngày có sàn nhưng chưa có trận đã công bố → 409 DAY_NOT_PUBLISHED', () => {
    expect(() =>
      buildDayPackage({
        event: PACKAGE_EVENT,
        day: 1,
        slots: [packageSlot({ id: 1 }), packageSlot({ id: 2, dayNumber: 2 })],
        rows: [packageRow(20, 2, 0), packageRow(30, null, null)],
      }),
    ).toThrow(new ConflictException('DAY_NOT_PUBLISHED'));
  });
});

const PUBLIC_EVENT = {
  id: 9,
  name: 'Giải thử',
  startTime: new Date('2026-11-22T01:00:00.000Z'),
  status: 'UPCOMING' as const,
  schedulePublishedAt: new Date('2026-12-09T08:07:23.020Z'),
};

// Sàn khi dựng lịch công khai: mặc định Sàn 1 ngày 1, 14:30, mỗi trận 15 phút, không nghỉ, không trễ.
function publicSlot(
  overrides: Partial<IPublicScheduleSlotInput> = {},
): IPublicScheduleSlotInput {
  return {
    id: 1,
    name: 'Sàn 1',
    dayNumber: 1,
    date: '2026-11-22',
    startTime: '14:30:00',
    matchMinutes: 15,
    restMinutes: 0,
    delayMinutes: 0,
    displayOrder: 0,
    ...overrides,
  };
}

// Trận đã công bố ở sàn `slotId`, vị trí `queuePosition`; hai góc đã có người.
function publicRow(
  id: number,
  slotId: number | null,
  queuePosition: number | null,
  overrides: Partial<IPublicScheduleRow['match']> = {},
): IPublicScheduleRow {
  return {
    slotId,
    queuePosition,
    match: {
      id,
      bout: id,
      round_label: 'Tứ kết',
      category_name: 'Jiu-Jitsu Gi Nam 62kg',
      discipline: 'Jiu-Jitsu Gi',
      gender: 'M',
      weight_class: '62',
      age_group: 'O18',
      status: 'SCHEDULED',
      win_corner: null,
      result_type: null,
      red: { name: 'Đỏ', year: '2005', club_short: 'DNA' },
      blue: { name: 'Xanh', year: '2009', club_short: 'KHO' },
      red_feeder_bout: null,
      blue_feeder_bout: null,
      ...overrides,
    },
  };
}

describe('buildPublicSchedule', () => {
  it('2 ngày, 2 sàn: ngày tăng dần, sàn theo thứ tự hiển thị, trận theo hàng chờ, giờ có trễ và nghỉ, giờ kết thúc', () => {
    const result = buildPublicSchedule({
      event: PUBLIC_EVENT,
      slots: [
        publicSlot({ id: 3, dayNumber: 2, date: '2026-11-23' }),
        publicSlot({ id: 1, name: 'Sàn 1', displayOrder: 1 }),
        publicSlot({
          id: 2,
          name: 'Sàn 2',
          displayOrder: 0,
          delayMinutes: 10,
          restMinutes: 5,
        }),
      ],
      rows: [
        publicRow(12, 2, 1),
        publicRow(11, 2, 0),
        publicRow(10, 1, 0),
        publicRow(30, 3, 0),
      ],
    });
    expect(result.days.map((day) => [day.day, day.date])).toEqual([
      [1, '2026-11-22'],
      [2, '2026-11-23'],
    ]);
    const [firstDay, secondDay] = result.days;
    expect(firstDay.slots.map((item) => item.name)).toEqual(['Sàn 2', 'Sàn 1']);
    const [floorTwo, floorOne] = firstDay.slots;
    // Sàn 2: bắt đầu 14:30 trễ 10 phút → 14:40; trận kế sau 15 + 5 phút nghỉ → 15:00.
    expect(floorTwo.matches.map((match) => [match.id, match.time])).toEqual([
      [11, '14:40'],
      [12, '15:00'],
    ]);
    expect(floorTwo.start_time).toBe('14:30');
    expect(floorTwo.end_time).toBe('15:15');
    expect(floorOne.matches.map((match) => match.time)).toEqual(['14:30']);
    expect(floorOne.end_time).toBe('14:45');
    expect(secondDay.slots[0].matches.map((match) => match.id)).toEqual([30]);
    expect(result).toMatchObject({
      not_published: false,
      event: {
        id: 9,
        start_time: '2026-11-22T01:00:00.000Z',
        schedule_published_at: '2026-12-09T08:07:23.020Z',
      },
    });
  });

  it('sàn không có trận có giờ kết thúc bằng giờ bắt đầu; trận trên sàn không còn trong danh sách bị bỏ', () => {
    const result = buildPublicSchedule({
      event: PUBLIC_EVENT,
      slots: [publicSlot({ id: 1 })],
      rows: [publicRow(50, 99, 0)],
    });
    expect(result.days[0].slots[0]).toMatchObject({
      start_time: '14:30',
      end_time: '14:30',
      matches: [],
    });
  });

  it('góc trống giữ null cùng số trận nguồn (null nếu trận nguồn chưa có số)', () => {
    const result = buildPublicSchedule({
      event: PUBLIC_EVENT,
      slots: [publicSlot()],
      rows: [
        publicRow(10, 1, 0, {
          red: null,
          blue: null,
          red_feeder_bout: 3,
          blue_feeder_bout: null,
        }),
      ],
    });
    expect(result.days[0].slots[0].matches[0]).toMatchObject({
      red: null,
      blue: null,
      red_feeder_bout: 3,
      blue_feeder_bout: null,
    });
  });

  it('trận đang đấu vào live_match_ids, trận chờ và đã xong thì không', () => {
    const result = buildPublicSchedule({
      event: PUBLIC_EVENT,
      slots: [publicSlot()],
      rows: [
        publicRow(10, 1, 0, { status: 'FINISHED' }),
        publicRow(11, 1, 1, { status: 'FIGHTING' }),
        publicRow(12, 1, 2),
      ],
    });
    expect(result.live_match_ids).toEqual([11]);
  });

  it('giải chưa công bố lần nào → not_published, không có ngày, không có trận đang đấu', () => {
    const result = buildPublicSchedule({
      event: { ...PUBLIC_EVENT, schedulePublishedAt: null },
      slots: [publicSlot()],
      rows: [publicRow(10, 1, 0, { status: 'FIGHTING' })],
    });
    expect(result).toMatchObject({
      not_published: true,
      days: [],
      live_match_ids: [],
      event: { schedule_published_at: null },
    });
  });
});
