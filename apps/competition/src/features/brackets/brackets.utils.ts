import { BadRequestException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type { Corner } from '../matches/entities/match.entity';
import type {
  IBracketPlan,
  IDrawEntry,
  IPlannedMatch,
} from './types/brackets.types';

/** Nguồn ngẫu nhiên mặc định của bốc thăm: số trong [0, 1) lấy từ crypto, lưới đều 47 bit. */
export function cryptoRandom(): number {
  return randomInt(2 ** 47) / 2 ** 47;
}

/** Cỡ nhánh loại trực tiếp: lũy thừa 2 nhỏ nhất ≥ `entryCount`, tối thiểu 2. */
export function getBracketSize(entryCount: number): number {
  let size = 2;
  while (size < entryCount) size *= 2;
  return size;
}

/**
 * Thứ tự ô theo đảo bit: k ô đầu rải đều mọi nửa, mọi phần tư… của nhánh.
 * size 8 → [0, 4, 2, 6, 1, 5, 3, 7].
 */
export function quadrantOrder(size: number): number[] {
  const bitCount = Math.log2(size);
  return Array.from({ length: size }, (_, index) => {
    let reversed = 0;
    for (let bit = 0; bit < bitCount; bit++) {
      if ((index >> bit) & 1) reversed |= 1 << (bitCount - 1 - bit);
    }
    return reversed;
  });
}

/** Vòng mà hai ô (từ 0) gặp nhau nếu cùng thắng tới đó, 1 là vòng đầu: (0, 1) → 1, (0, 2) → 2, (0, 4) → 3. */
export function meetRound(slotA: number, slotB: number): number {
  return 32 - Math.clz32(slotA ^ slotB);
}

/**
 * Bốc thăm loại trực tiếp. Trả `slots` (registrationId, `null` là BYE); cặp vòng 1 là ô `(2i, 2i+1)`.
 * - Ô BYE cố định theo cấu trúc: b ô cuối của `quadrantOrder` (mỗi cặp tối đa một BYE, BYE chia đều hai nửa mọi khối).
 * - Sơ đồ hợp lệ: ở mọi nút của cây, người mỗi CLB chia cho hai nhánh con lệch nhau tối đa 1. Cách chia này luôn làm
 *   được và cho số cặp đồng đội gặp nhau ở từng vòng ít nhất có thể (CLB 2 người luôn chỉ gặp ở chung kết).
 * - Bốc đều trên mọi sơ đồ hợp lệ (như bốc thăm giấy, sai luật thì bốc lại): mỗi nút đếm chính xác số cách xếp còn lại
 *   rồi chọn cách chia theo đúng trọng số; người trong CLB vào các ô của CLB ngẫu nhiên; cuối cùng lật ngẫu nhiên hai
 *   nửa mọi khối (không đổi vòng gặp nhau, làm ô đầu nhánh, vị trí BYE và góc của người được BYE ngẫu nhiên).
 * - Không tách CLB: mỗi người một nhóm, mọi hoán vị như nhau.
 */
export function drawKnockoutSlots(
  entries: IDrawEntry[],
  avoidSameClub: boolean,
  random: () => number = cryptoRandom,
): (number | null)[] {
  assertEnoughEntries(entries.length);
  const size = getBracketSize(entries.length);
  const byeSlots = new Set(quadrantOrder(size).slice(entries.length));
  // openBefore[i] = số ô có người trong [0, i).
  const openBefore = [0];
  for (let slot = 0; slot < size; slot++) {
    openBefore.push(openBefore[slot] + (byeSlots.has(slot) ? 0 : 1));
  }
  const layout: ILayout = {
    capacityOf: (start, length) =>
      openBefore[start + length] - openBefore[start],
    memo: new Map(),
  };

  const groups = avoidSameClub
    ? groupByClub(entries)
    : entries.map((entry) => [entry]);
  const groupOfSlot: (number | null)[] = new Array(size).fill(null);
  placeGroups(
    layout,
    0,
    size,
    groups.map((group, index) => ({ group: index, count: group.length })),
    groupOfSlot,
    random,
  );

  const slots: (number | null)[] = new Array(size).fill(null);
  groups.forEach((group, index) => {
    const people = shuffleInPlace(
      group.map((entry) => entry.registrationId),
      random,
    );
    let next = 0;
    groupOfSlot.forEach((owner, slot) => {
      if (owner === index) slots[slot] = people[next++];
    });
  });
  flipBranches(slots, 0, size, random);
  return slots;
}

/** Vòng tròn (circle method) trên danh sách đã xáo: mỗi cặp `[đỏ, xanh]` gặp đúng một lần, n lẻ thì mỗi vòng một người nghỉ. */
export function drawRoundRobin(
  entries: IDrawEntry[],
  random: () => number = cryptoRandom,
): Array<Array<[number, number]>> {
  assertEnoughEntries(entries.length);
  const ids = shuffleInPlace(
    entries.map((entry) => entry.registrationId),
    random,
  );
  const circle: (number | null)[] = ids.length % 2 === 0 ? ids : [...ids, null];
  const fixed = circle[0];
  const rotating = circle.slice(1);
  const rounds: Array<Array<[number, number]>> = [];
  for (let round = 0; round < circle.length - 1; round++) {
    const current = [fixed, ...rotating];
    const pairs: Array<[number, number]> = [];
    for (let index = 0; index < current.length / 2; index++) {
      const red = current[index];
      const blue = current[current.length - 1 - index];
      if (red !== null && blue !== null) pairs.push([red, blue]);
    }
    rounds.push(pairs);
    // Giữ người đầu, đưa người cuối lên vị trí thứ hai.
    rotating.unshift(...rotating.splice(-1));
  }
  return rounds;
}

/** Cặp vòng 1 (ô `2i`, `2i+1`) có hai người cùng CLB. */
export function findSameClubFirstRoundPairs(
  slots: (number | null)[],
  clubIdByRegistration: Map<number, number>,
): Array<[number, number]> {
  const pairs: Array<[number, number]> = [];
  for (let slot = 0; slot < slots.length; slot += 2) {
    const red = slots[slot];
    const blue = slots[slot + 1];
    if (
      red !== null &&
      blue !== null &&
      clubIdByRegistration.get(red) === clubIdByRegistration.get(blue)
    ) {
      pairs.push([red, blue]);
    }
  }
  return pairs;
}

/**
 * Dựng mọi trận KO từ `slots` (của bốc thăm hoặc BTC xếp tay). Trận BYE: người có mặt ở góc đỏ, thắng sẵn và được điền
 * vào góc của trận vòng 2 mà nhánh đó dẫn tới. Trận `i` của vòng r nhận người thắng trận `2i` (góc đỏ) và `2i+1` (góc
 * xanh) của vòng r−1.
 */
export function buildKnockoutPlan(
  slots: (number | null)[],
  participantIds: number[],
): IBracketPlan {
  assertEnoughEntries(new Set(participantIds).size);
  assertValidSlots(slots, participantIds);
  const roundCount = Math.log2(slots.length);
  const rounds: IPlannedMatch[][] = [];
  for (let roundNumber = 1; roundNumber <= roundCount; roundNumber++) {
    const isFinal = roundNumber === roundCount;
    rounds.push(
      Array.from({ length: slots.length >> roundNumber }, (_, position) => {
        const nextCorner: Corner = position % 2 === 0 ? 'RED' : 'BLUE';
        return {
          roundNumber,
          branchPosition: position,
          redRegistrationId: null,
          blueRegistrationId: null,
          status: 'SCHEDULED',
          winCorner: null,
          nextBranchPosition: isFinal ? null : Math.floor(position / 2),
          nextCorner: isFinal ? null : nextCorner,
        };
      }),
    );
  }

  rounds[0].forEach((match, position) => {
    const red = slots[2 * position];
    const blue = slots[2 * position + 1];
    if (red !== null && blue !== null) {
      match.redRegistrationId = red;
      match.blueRegistrationId = blue;
      return;
    }
    const present = red ?? blue;
    match.redRegistrationId = present;
    match.status = 'BYE';
    match.winCorner = 'RED';
    if (match.nextBranchPosition === null) return;
    const next = rounds[1][match.nextBranchPosition];
    if (match.nextCorner === 'RED') next.redRegistrationId = present;
    else next.blueRegistrationId = present;
  });
  return { rounds };
}

/** Kế hoạch trận vòng tròn: vòng r (từ 1), vị trí trận trong vòng, không có trận kế. */
export function buildRoundRobinPlan(
  rounds: Array<Array<[number, number]>>,
): IBracketPlan {
  return {
    rounds: rounds.map((pairs, index) =>
      pairs.map(([red, blue], position) => ({
        roundNumber: index + 1,
        branchPosition: position,
        redRegistrationId: red,
        blueRegistrationId: blue,
        status: 'SCHEDULED',
        winCorner: null,
        nextBranchPosition: null,
        nextCorner: null,
      })),
    ),
  };
}

// Sơ đồ cần ít nhất 2 người: 0 người không dựng được nhánh, 1 người thành trận chung kết BYE không bao giờ kết thúc.
function assertEnoughEntries(entryCount: number): void {
  if (entryCount < 2) throw new BadRequestException('NOT_ENOUGH_ENTRIES');
}

// Độ dài đúng cỡ nhánh của số người; không cặp nào cả hai ô BYE; mỗi người tham gia có đúng một ô.
function assertValidSlots(
  slots: (number | null)[],
  participantIds: number[],
): void {
  const participants = new Set(participantIds);
  const placed = slots.filter((id): id is number => id !== null);
  const isValid =
    slots.length === getBracketSize(participants.size) &&
    slots.every(
      (id, index) =>
        index % 2 === 1 || id !== null || slots[index + 1] !== null,
    ) &&
    new Set(placed).size === placed.length &&
    placed.length === participants.size &&
    placed.every((id) => participants.has(id));
  if (!isValid) throw new BadRequestException('INVALID_SLOTS');
}

function groupByClub(entries: IDrawEntry[]): IDrawEntry[][] {
  const groups = new Map<number, IDrawEntry[]>();
  for (const entry of entries) {
    const group = groups.get(entry.clubId);
    if (group) group.push(entry);
    else groups.set(entry.clubId, [entry]);
  }
  return [...groups.values()];
}

// Cấu trúc ô của một lần bốc: số ô có người của khối, bộ nhớ đếm số cách xếp.
interface ILayout {
  capacityOf: (start: number, length: number) => number;
  memo: Map<string, bigint>;
}

// Số người của một nhóm (CLB) cần xếp trong một khối.
interface IGroupCount {
  group: number;
  count: number;
}

// Một cách chia ở một nút: với mỗi số người lẻ x, bao nhiêu nhóm có x người đưa phần hơn sang trái; `ways` = số cách
// chọn các nhóm đó.
interface ISplit {
  extraLeft: Map<number, number>;
  ways: bigint;
}

/**
 * Xếp các nhóm vào khối [start, start + length): chọn cách chia ở nút theo trọng số = số cách chọn nhóm × số cách xếp
 * của hai nhánh con, chọn nhóm nhận phần hơn đều trong các nhóm cùng số người, rồi đệ quy. Kết quả ghi vào
 * `groupOfSlot`.
 */
function placeGroups(
  layout: ILayout,
  start: number,
  length: number,
  groupCounts: IGroupCount[],
  groupOfSlot: (number | null)[],
  random: () => number,
): void {
  const present = groupCounts.filter((item) => item.count > 0);
  if (length === 1) {
    if (present.length > 0) groupOfSlot[start] = present[0].group;
    return;
  }
  const half = length / 2;
  const counts = toCountMultiset(present);
  const options = listSplits(counts, layout.capacityOf(start, half)).map(
    (split) => ({
      split,
      weight:
        split.ways *
        countLayouts(layout, start, half, halveCounts(counts, split, true)) *
        countLayouts(
          layout,
          start + half,
          half,
          halveCounts(counts, split, false),
        ),
    }),
  );
  let pick = randomBigIntBelow(
    options.reduce((total, option) => total + option.weight, 0n),
    random,
  );
  const chosen =
    options.find((option) => {
      if (pick < option.weight) return true;
      pick -= option.weight;
      return false;
    }) ?? options[options.length - 1];

  const left: IGroupCount[] = [];
  const right: IGroupCount[] = [];
  for (const [count, items] of groupBy(present, (item) => item.count)) {
    const small = Math.floor(count / 2);
    const extraLeft = chosen.split.extraLeft.get(count) ?? 0;
    shuffleInPlace(items, random).forEach((item, index) => {
      const leftCount =
        count % 2 === 1 && index < extraLeft ? small + 1 : small;
      left.push({ group: item.group, count: leftCount });
      right.push({ group: item.group, count: count - leftCount });
    });
  }
  placeGroups(layout, start, half, left, groupOfSlot, random);
  placeGroups(layout, start + half, half, right, groupOfSlot, random);
}

// Số cách xếp các nhóm (đếm phân biệt nhóm, chưa tính hoán vị người trong nhóm) vào khối, theo luật chia đều mọi nút.
function countLayouts(
  layout: ILayout,
  start: number,
  length: number,
  counts: Map<number, number>,
): bigint {
  if (length === 1) return 1n;
  const key = `${start}:${length}|${[...counts]
    .sort((a, b) => a[0] - b[0])
    .join(';')}`;
  const cached = layout.memo.get(key);
  if (cached !== undefined) return cached;
  const half = length / 2;
  let total = 0n;
  for (const split of listSplits(counts, layout.capacityOf(start, half))) {
    total +=
      split.ways *
      countLayouts(layout, start, half, halveCounts(counts, split, true)) *
      countLayouts(
        layout,
        start + half,
        half,
        halveCounts(counts, split, false),
      );
  }
  layout.memo.set(key, total);
  return total;
}

/**
 * Mọi cách chia `counts` (số người → số nhóm có ngần ấy người) cho hai nhánh con: nhóm chẵn chia đôi, nhóm lẻ đưa phần
 * hơn sang trái hoặc phải, sao cho bên trái đúng `leftCapacity` người.
 */
function listSplits(
  counts: Map<number, number>,
  leftCapacity: number,
): ISplit[] {
  const oddCounts = [...counts.keys()].filter((count) => count % 2 === 1);
  let baseLeft = 0;
  for (const [count, groupCount] of counts) {
    baseLeft += Math.floor(count / 2) * groupCount;
  }
  const splits: ISplit[] = [];
  const choose = (
    index: number,
    remaining: number,
    extraLeft: Map<number, number>,
    ways: bigint,
  ) => {
    if (index === oddCounts.length) {
      if (remaining === 0) splits.push({ extraLeft: new Map(extraLeft), ways });
      return;
    }
    const count = oddCounts[index];
    const groupCount = counts.get(count) ?? 0;
    for (let taken = 0; taken <= Math.min(groupCount, remaining); taken++) {
      extraLeft.set(count, taken);
      choose(
        index + 1,
        remaining - taken,
        extraLeft,
        ways * binomial(groupCount, taken),
      );
    }
    extraLeft.delete(count);
  };
  if (leftCapacity >= baseLeft)
    choose(0, leftCapacity - baseLeft, new Map(), 1n);
  return splits;
}

// Số người của các nhóm ở nhánh con trái (`toLeft`) hoặc phải theo cách chia `split`.
function halveCounts(
  counts: Map<number, number>,
  split: ISplit,
  toLeft: boolean,
): Map<number, number> {
  const result = new Map<number, number>();
  const add = (count: number, groupCount: number) => {
    if (count > 0 && groupCount > 0) {
      result.set(count, (result.get(count) ?? 0) + groupCount);
    }
  };
  for (const [count, groupCount] of counts) {
    const small = Math.floor(count / 2);
    if (count % 2 === 0) {
      add(small, groupCount);
      continue;
    }
    const extraLeft = split.extraLeft.get(count) ?? 0;
    const larger = toLeft ? extraLeft : groupCount - extraLeft;
    add(small + 1, larger);
    add(small, groupCount - larger);
  }
  return result;
}

function toCountMultiset(groupCounts: IGroupCount[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const { count } of groupCounts) {
    counts.set(count, (counts.get(count) ?? 0) + 1);
  }
  return counts;
}

function groupBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

// Lật ngẫu nhiên hai nửa của khối [start, start + length) rồi đệ quy xuống từng nửa.
function flipBranches<T>(
  slots: T[],
  start: number,
  length: number,
  random: () => number,
): void {
  if (length < 2) return;
  const half = length / 2;
  if (random() < 0.5) {
    for (let offset = 0; offset < half; offset++) {
      swapItems(slots, start + offset, start + half + offset);
    }
  }
  flipBranches(slots, start, half, random);
  flipBranches(slots, start + half, half, random);
}

// Fisher–Yates tại chỗ; chỉ số rút bằng phép loại bỏ nên mọi hoán vị đồng xác suất.
function shuffleInPlace<T>(items: T[], random: () => number): T[] {
  for (let index = items.length - 1; index > 0; index--) {
    swapItems(
      items,
      index,
      Number(randomBigIntBelow(BigInt(index + 1), random)),
    );
  }
  return items;
}

function swapItems<T>(items: T[], a: number, b: number): void {
  [items[a], items[b]] = [items[b], items[a]];
}

/** Tổ hợp chập k của n (0 khi k ngoài [0, n]). */
function binomial(n: number, k: number): bigint {
  if (k < 0 || k > n) return 0n;
  let result = 1n;
  for (let i = 1; i <= k; i++) {
    result = (result * BigInt(n - k + i)) / BigInt(i);
  }
  return result;
}

// Rút đều một số trong [0, total) (total > 0): ghép khối 32 bit rồi loại giá trị vượt total để không lệch phân bố.
function randomBigIntBelow(total: bigint, random: () => number): bigint {
  const bitCount = total.toString(2).length;
  const chunkCount = Math.ceil(bitCount / 32);
  const mask = (1n << BigInt(bitCount)) - 1n;
  for (;;) {
    let value = 0n;
    for (let chunk = 0; chunk < chunkCount; chunk++) {
      value = (value << 32n) | BigInt(Math.floor(random() * 4294967296));
    }
    value &= mask;
    if (value < total) return value;
  }
}
