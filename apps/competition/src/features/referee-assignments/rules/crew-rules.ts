import {
  type ICrewMatch,
  type ICrewMember,
  type ICrewRules,
  type ICrewViolation,
  SEAT_ROLES,
  type SeatRole,
} from '../types/referee-assignments.types';

// Luật ê-kíp (chống "dính cứng"): cùng một nhóm người không đứng liền nhau quá nhiều trận và không ngồi lại đúng ô cũ.
// Chép logic từ referee-crew-rules.js của mma; ghế ở đây luôn có ô rõ (J1/J2/J3/REF) nên không cần mô phỏng ô trống.

// Ngưỡng mặc định của đề xuất: cả bộ 4 người không đứng liền 2 trận; cùng nhóm 2 người không quá 2 trận liền.
export const DEFAULT_CREW_RULES: ICrewRules = {
  maxRunFullCrew: 1,
  maxRunNearCrew: 2,
};

// Số người của một ê-kíp đủ bộ (3 giám định + trọng tài đài) và số người tối thiểu trùng để gọi là "cùng nhóm".
const FULL_CREW_SIZE = 4;
const NEAR_MIN_OVERLAP = 2;

// Một trận đã chuẩn hóa: các id (đã sắp), cờ đủ bộ, và ô mỗi người đang ngồi.
interface ICrewEntry {
  matchId: number;
  members: ICrewMember[];
  ids: number[];
  idSet: Set<number>;
  isFull: boolean;
  seats: Map<number, Set<SeatRole>>;
}

// Một chuỗi trận liền nhau đang mở chứa một người, kèm các ô người đó đã ngồi trong chuỗi.
interface IOpenRun {
  start: number;
  seats: Set<SeatRole>;
}

// Số trận lớn nhất mà một trận cần nhìn lại: ngưỡng lớn nhất khác null; cả hai null thì 0 (tắt hoàn toàn).
export function getWindowSpan(rules: ICrewRules): number {
  return Math.max(
    0,
    ...[rules.maxRunFullCrew, rules.maxRunNearCrew].filter(
      (value): value is number => value !== null,
    ),
  );
}

// Mọi tổ hợp `size` phần tử của `items` (giữ thứ tự).
function combinations<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  const picked: T[] = [];
  const walk = (start: number) => {
    if (picked.length === size) {
      result.push(picked.slice());
      return;
    }
    for (let index = start; index < items.length; index += 1) {
      picked.push(items[index]);
      walk(index + 1);
      picked.pop();
    }
  };
  walk(0);
  return result;
}

// Chuẩn hóa một trận: gom ô theo người, sắp id. Người chưa có ô (seat null) vẫn tính vào danh sách người, chưa có ô nào.
// `members` chỉ được sao chép khi có người chưa có ô (buildView sẽ điền ô vào bản sao), còn lại dùng chung mảng chỉ đọc.
function createEntry(matchId: number, members: ICrewMember[]): ICrewEntry {
  const seats = new Map<number, Set<SeatRole>>();
  const ids: number[] = [];
  let hasUnseated = false;
  for (const member of members) {
    if (!ids.includes(member.refereeId)) ids.push(member.refereeId);
    if (member.seat === null) {
      hasUnseated = true;
      continue;
    }
    const held = seats.get(member.refereeId);
    if (held) held.add(member.seat);
    else seats.set(member.refereeId, new Set([member.seat]));
  }
  ids.sort((a, b) => a - b);
  return {
    matchId,
    members: hasUnseated ? members.map((member) => ({ ...member })) : members,
    ids,
    idSet: new Set(ids),
    isFull: ids.length === FULL_CREW_SIZE,
    seats,
  };
}

// Chọn ô giám định cho những người chưa có ô sao cho ít lặp ô cũ nhất (so với các ô họ đã ngồi trong chuỗi đang mở).
// Hòa thì lấy cách đầu tiên theo thứ tự từ điển: id nhỏ hơn nhận ô đứng trước.
function chooseJudgeSeats(
  history: Map<number, Set<SeatRole>>,
  freeSeats: SeatRole[],
  refereeIds: number[],
): Map<number, SeatRole> {
  const free = SEAT_ROLES.filter((seat) => freeSeats.includes(seat));
  const people = [...refereeIds].sort((a, b) => a - b);
  if (people.length > free.length) {
    throw new RangeError(
      `${people.length} giám định nhưng chỉ ${free.length} ô giám định trống`,
    );
  }
  const used: boolean[] = free.map(() => false);
  const chosen: SeatRole[] = [];
  const state: { best: SeatRole[] | null; bestCost: number } = {
    best: null,
    bestCost: Infinity,
  };
  const walk = (depth: number, cost: number) => {
    // Chỉ cách tốt hơn hẳn mới thay: hòa giữ cách đến trước theo thứ tự từ điển.
    if (cost >= state.bestCost) return;
    if (depth === people.length) {
      state.bestCost = cost;
      state.best = chosen.slice();
      return;
    }
    const seen = history.get(people[depth]);
    for (let index = 0; index < free.length; index += 1) {
      if (used[index]) continue;
      used[index] = true;
      chosen[depth] = free[index];
      walk(depth + 1, cost + (seen?.has(free[index]) ? 1 : 0));
      used[index] = false;
    }
  };
  walk(0, 0);
  const result = new Map<number, SeatRole>();
  const best = state.best ?? [];
  people.forEach((id, index) => result.set(id, best[index]));
  return result;
}

// Dựng bảng các trận từ `lowest` đến `highest`; giám định chưa có ô được mô phỏng lần lượt, lịch sử ô bắt đầu rỗng ở `lowest`.
function buildView(
  sequence: ICrewMatch[],
  lowest: number,
  highest: number,
  rules: ICrewRules,
): ICrewEntry[] {
  const view: ICrewEntry[] = [];
  for (let position = lowest; position <= highest; position += 1) {
    const match = sequence[position];
    const entry = createEntry(match.matchId, match.members);
    view[position] = entry;
    const unseated = entry.members.filter((member) => member.seat === null);
    if (unseated.length === 0) continue;
    if (!match.freeJudgeSeats) {
      throw new Error(
        `Trận ${match.matchId}: có giám định chưa có ô nhưng thiếu freeJudgeSeats`,
      );
    }
    const history = new Map<number, Set<SeatRole>>();
    for (const member of unseated) {
      const seen = new Set<SeatRole>();
      for (const run of findOpenRuns(view, position, lowest, rules, member.refereeId)) {
        for (const seat of run.seats) seen.add(seat);
      }
      history.set(member.refereeId, seen);
    }
    const chosen = chooseJudgeSeats(
      history,
      match.freeJudgeSeats,
      unseated.map((member) => member.refereeId),
    );
    for (const member of unseated) {
      const seat = chosen.get(member.refereeId);
      if (seat === undefined) continue;
      member.seat = seat;
      const held = entry.seats.get(member.refereeId) ?? new Set<SeatRole>();
      held.add(seat);
      entry.seats.set(member.refereeId, held);
    }
  }
  return view;
}

// Hai trận có cùng đủ bộ 4 người.
function isSameCrew(a: ICrewEntry, b: ICrewEntry): boolean {
  return (
    a.isFull &&
    b.isFull &&
    a.ids.length === b.ids.length &&
    a.ids.every((id, index) => id === b.ids[index])
  );
}

// Trận có đủ mọi người trong nhóm.
function containsAll(entry: ICrewEntry, ids: number[]): boolean {
  return ids.every((id) => entry.idSet.has(id));
}

// Các ô một người đã ngồi trong khoảng trận [from, to).
function collectSeats(
  view: ICrewEntry[],
  from: number,
  to: number,
  refereeId: number,
): Set<SeatRole> {
  const seats = new Set<SeatRole>();
  for (let index = from; index < to; index += 1) {
    for (const seat of view[index].seats.get(refereeId) ?? []) seats.add(seat);
  }
  return seats;
}

// Các chuỗi đang mở chứa người này và kết thúc ngay trước trận `index` (không nhìn quá `lowest`): chuỗi cả bộ khi luật
// full bật và trận `index` đủ bộ; chuỗi của từng nhóm 2 người chứa người này khi luật near bật.
function findOpenRuns(
  view: ICrewEntry[],
  index: number,
  lowest: number,
  rules: ICrewRules,
  refereeId: number,
): IOpenRun[] {
  const current = view[index];
  const runs: IOpenRun[] = [];
  if (rules.maxRunFullCrew !== null && current.isFull) {
    let start = index;
    while (start - 1 >= lowest && isSameCrew(view[start - 1], current)) {
      start -= 1;
    }
    if (start < index) {
      runs.push({
        start,
        seats: collectSeats(view, start, index, refereeId),
      });
    }
  }
  if (rules.maxRunNearCrew !== null) {
    const others = current.ids.filter((id) => id !== refereeId);
    for (const partners of combinations(others, NEAR_MIN_OVERLAP - 1)) {
      const group = [refereeId, ...partners];
      let start = index;
      while (start - 1 >= lowest && containsAll(view[start - 1], group)) {
        start -= 1;
      }
      if (start < index) {
        runs.push({
          start,
          seats: collectSeats(view, start, index, refereeId),
        });
      }
    }
  }
  return runs;
}

// Chỉ số bắt đầu sớm nhất của chuỗi mà ô này lặp lại; null nếu không lặp.
function findSeatRepeatStart(
  view: ICrewEntry[],
  index: number,
  lowest: number,
  rules: ICrewRules,
  refereeId: number,
  seat: SeatRole,
): number | null {
  let earliest: number | null = null;
  for (const run of findOpenRuns(view, index, lowest, rules, refereeId)) {
    if (run.seats.has(seat)) {
      earliest =
        earliest === null ? run.start : Math.min(earliest, run.start);
    }
  }
  return earliest;
}

// Số vi phạm của trận `index` khi chỉ nhìn các trận từ `lowest`.
function penaltyAt(
  view: ICrewEntry[],
  index: number,
  lowest: number,
  rules: ICrewRules,
): number {
  const current = view[index];
  let penalty = 0;
  if (rules.maxRunFullCrew !== null && current.isFull) {
    let length = 1;
    while (
      index - length >= lowest &&
      isSameCrew(view[index - length], current)
    ) {
      length += 1;
    }
    if (length > rules.maxRunFullCrew) penalty += 1;
  }
  if (rules.maxRunNearCrew !== null) {
    for (const group of combinations(current.ids, NEAR_MIN_OVERLAP)) {
      let length = 1;
      while (
        index - length >= lowest &&
        containsAll(view[index - length], group)
      ) {
        length += 1;
      }
      if (length > rules.maxRunNearCrew) penalty += 1;
    }
  }
  for (const member of current.members) {
    if (member.seat === null) continue;
    if (
      findSeatRepeatStart(view, index, lowest, rules, member.refereeId, member.seat) !==
      null
    ) {
      penalty += 1;
    }
  }
  return penalty;
}

// Số vi phạm gán cho trận `index` của chuỗi, chỉ đọc các trận từ index - (cửa sổ) đến index. Bộ xếp dùng hàm này để
// so cách xếp ghế cho trận đang xét mà không phải duyệt cả sàn.
export function getMatchPenalty(
  sequence: ICrewMatch[],
  index: number,
  rules: ICrewRules,
): number {
  const span = getWindowSpan(rules);
  if (span === 0 || index < 0 || index >= sequence.length) return 0;
  const lowest = Math.max(0, index - span);
  return penaltyAt(buildView(sequence, lowest, index, rules), index, lowest, rules);
}

// Liệt kê đầy đủ vi phạm của một sàn (không giới hạn cửa sổ): chuỗi cả bộ quá ngưỡng, chuỗi nhóm quá ngưỡng, ô ngồi lại.
export function findCrewViolations(
  sequence: ICrewMatch[],
  rules: ICrewRules,
): ICrewViolation[] {
  const count = sequence.length;
  if (count === 0) return [];
  const view = buildView(sequence, 0, count - 1, rules);
  const violations: ICrewViolation[] = [];
  const idsOf = (from: number, to: number) =>
    view.slice(from, to + 1).map((entry) => entry.matchId);

  // Bước 1: chuỗi cả bộ 4 người liền nhau quá ngưỡng.
  if (rules.maxRunFullCrew !== null) {
    for (let start = 0; start < count; start += 1) {
      if (!view[start].isFull) continue;
      if (start > 0 && isSameCrew(view[start - 1], view[start])) continue;
      let end = start;
      while (end + 1 < count && isSameCrew(view[end + 1], view[start])) end += 1;
      const runLength = end - start + 1;
      if (runLength > rules.maxRunFullCrew) {
        violations.push({
          code: 'CREW_FULL_REPEAT',
          matchIds: idsOf(start, end),
          refereeIds: view[start].ids.slice(),
          runLength,
          limit: rules.maxRunFullCrew,
        });
      }
    }
  }

  // Bước 2: chuỗi cùng nhóm 2 người trở lên quá ngưỡng; các nhóm cùng khoảng trận gộp thành một vi phạm.
  if (rules.maxRunNearCrew !== null) {
    const merged = new Map<
      string,
      { start: number; end: number; ids: Set<number> }
    >();
    for (let start = 0; start < count; start += 1) {
      for (const group of combinations(view[start].ids, NEAR_MIN_OVERLAP)) {
        if (start > 0 && containsAll(view[start - 1], group)) continue;
        let end = start;
        while (end + 1 < count && containsAll(view[end + 1], group)) end += 1;
        if (end - start + 1 <= rules.maxRunNearCrew) continue;
        const key = `${start}-${end}`;
        const run = merged.get(key) ?? { start, end, ids: new Set<number>() };
        for (const id of group) run.ids.add(id);
        merged.set(key, run);
      }
    }
    const runs = [...merged.values()].sort(
      (a, b) => a.start - b.start || a.end - b.end,
    );
    for (const run of runs) {
      violations.push({
        code: 'CREW_NEAR_REPEAT',
        matchIds: idsOf(run.start, run.end),
        refereeIds: [...run.ids].sort((a, b) => a - b),
        runLength: run.end - run.start + 1,
        limit: rules.maxRunNearCrew,
      });
    }
  }

  // Bước 3: người ngồi lại đúng ô cũ trong một chuỗi đang mở.
  for (let index = 0; index < count; index += 1) {
    const members = [...view[index].members].sort(
      (a, b) => a.refereeId - b.refereeId,
    );
    for (const member of members) {
      if (member.seat === null) continue;
      const start = findSeatRepeatStart(
        view,
        index,
        0,
        rules,
        member.refereeId,
        member.seat,
      );
      if (start === null) continue;
      violations.push({
        code: 'CREW_SEAT_REPEAT',
        matchIds: idsOf(start, index),
        refereeIds: [member.refereeId],
        runLength: null,
        limit: null,
      });
    }
  }
  return violations;
}
