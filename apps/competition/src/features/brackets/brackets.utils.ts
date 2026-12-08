import { BadRequestException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type { Corner } from '../matches/entities/match.entity';
import type {
  IBracketPlan,
  IDrawEntry,
  IPlannedMatch,
} from './types/brackets.types';

// Thuật toán bốc thăm chép từ mma-be (`api/services/MMA/bracket-algorithms.js`), đổi sang ô đánh số từ 0.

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
 * - Ô BYE cố định theo cấu trúc (b ô cuối của `quadrantOrder`, mỗi cặp tối đa một BYE), nên BYE rải đều các nhánh.
 * - Người được BYE rút đều trong mọi tập giữ số cặp cùng CLB ở vòng 1 tối thiểu `max(0, F − size/2)` (F = số người của
 *   CLB đông nhất).
 * - Tách CLB: đặt từng người vào ô xa đồng đội đã đặt nhất, rồi đổi chỗ hai người khác CLB khi số cặp đồng đội gặp nhau
 *   ở vòng 1, rồi vòng 2… giảm được. Hai người cùng CLB rơi hai nửa nhánh, chỉ gặp nhau ở chung kết. Phép đổi được đổi
 *   cả người được BYE (khác mma-be): A2 B2 C2 D1 mà D được BYE thì không thể tách cả ba cặp, đổi BYE sang A thì tách được.
 */
export function drawKnockoutSlots(
  entries: IDrawEntry[],
  avoidSameClub: boolean,
  random: () => number = cryptoRandom,
): (number | null)[] {
  assertEnoughEntries(entries.length);
  const size = getBracketSize(entries.length);
  const byeCount = size - entries.length;
  const firstRoundMatchCount = (entries.length - byeCount) / 2;

  // Không tách CLB: mỗi người một nhóm, coi như không ai cùng CLB.
  const groups = avoidSameClub
    ? groupByClub(entries)
    : entries.map((entry) => [entry]);
  // Xáo trước rồi sắp ổn định theo cỡ giảm dần: các nhóm cùng cỡ có thứ tự ngẫu nhiên.
  shuffleInPlace(groups, random);
  for (const group of groups) shuffleInPlace(group, random);
  groups.sort((a, b) => b.length - a.length);

  const minFirstRoundClashes = Math.max(0, groups[0].length - size / 2);
  const byeCounts = drawByeCounts(
    groups.map((group) => group.length),
    byeCount,
    firstRoundMatchCount + minFirstRoundClashes,
    random,
  );
  const byeReceivers = new Set(
    groups.flatMap((group, index) => group.slice(0, byeCounts[index])),
  );
  // Xáo lại trong nhóm để thứ tự đặt không lộ ai được BYE.
  for (const group of groups) shuffleInPlace(group, random);

  const order = quadrantOrder(size);
  const byeSlots = new Set(order.slice(size - byeCount));
  const isReceiverSlot = (slot: number) => byeSlots.has(slot ^ 1);
  const slots: (IDrawEntry | null)[] = new Array(size).fill(null);

  for (const entry of groups.flat()) {
    const wantsReceiverSlot = byeReceivers.has(entry);
    let bestSlot = -1;
    let bestScore = -1;
    for (const slot of order) {
      if (
        slots[slot] !== null ||
        byeSlots.has(slot) ||
        isReceiverSlot(slot) !== wantsReceiverSlot
      ) {
        continue;
      }
      // Điểm của ô = vòng sớm nhất gặp đồng đội đã đặt; chưa có đồng đội thì mọi ô bằng nhau (lấy ô trước trong order).
      let score = Infinity;
      if (avoidSameClub) {
        slots.forEach((placed, placedSlot) => {
          if (placed?.clubId === entry.clubId) {
            score = Math.min(score, meetRound(slot, placedSlot));
          }
        });
      }
      if (score > bestScore) {
        bestSlot = slot;
        bestScore = score;
      }
    }
    slots[bestSlot] = entry;
  }

  if (avoidSameClub) {
    improveBySwaps(
      slots,
      order.filter((slot) => !byeSlots.has(slot)),
    );
  }
  flipBranches(slots, 0, size, random);
  return slots.map((entry) => entry?.registrationId ?? null);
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

/**
 * Số người được BYE của từng nhóm, rút đều trên mọi tập người được BYE hợp lệ: mỗi nhóm còn tối đa
 * `maxFirstRoundPerGroup` người phải đấu vòng 1. Nhóm g người nhận k BYE có C(g, k) cách, nên rút k theo trọng số
 * C(g, k) × số cách của các nhóm phía sau.
 */
function drawByeCounts(
  groupSizes: number[],
  byeCount: number,
  maxFirstRoundPerGroup: number,
  random: () => number,
): number[] {
  // ways[i][r] = số cách chọn r người được BYE từ nhóm i tới hết.
  const ways = Array.from({ length: groupSizes.length + 1 }, () =>
    new Array<bigint>(byeCount + 1).fill(0n),
  );
  ways[groupSizes.length][0] = 1n;
  for (let group = groupSizes.length - 1; group >= 0; group--) {
    const size = groupSizes[group];
    for (let remaining = 0; remaining <= byeCount; remaining++) {
      let total = 0n;
      for (
        let take = Math.max(0, size - maxFirstRoundPerGroup);
        take <= Math.min(size, remaining);
        take++
      ) {
        total += binomial(size, take) * ways[group + 1][remaining - take];
      }
      ways[group][remaining] = total;
    }
  }
  // Không có tập hợp lệ thì phép rút bên dưới lặp mãi; tối thiểu ở vòng 1 được chọn để luôn có.
  if (ways[0][byeCount] === 0n) {
    throw new Error('drawByeCounts: không có tập người được BYE hợp lệ');
  }

  const counts: number[] = [];
  let remaining = byeCount;
  groupSizes.forEach((size, group) => {
    let pick = randomBigIntBelow(ways[group][remaining], random);
    for (
      let take = Math.max(0, size - maxFirstRoundPerGroup);
      take <= Math.min(size, remaining);
      take++
    ) {
      const weight = binomial(size, take) * ways[group + 1][remaining - take];
      if (pick < weight) {
        counts.push(take);
        remaining -= take;
        return;
      }
      pick -= weight;
    }
  });
  return counts;
}

/**
 * Tìm kiếm cục bộ: mỗi lượt áp phép đổi chỗ hai người khác CLB (kể cả người được BYE với người đấu vòng 1) làm vector
 * đồng đội giảm nhiều nhất theo thứ tự từ điển, vòng 1 trước. Vector giảm hẳn sau mỗi lượt nên vòng lặp dừng; số cặp
 * cùng CLB ở vòng 1 không bao giờ tăng. Vector sau phép đổi tính từ đồng đội của hai người bị đổi, không đếm lại cả sơ đồ.
 */
function improveBySwaps(
  slots: (IDrawEntry | null)[],
  occupiedSlots: number[],
): void {
  let current = countTeammateMeetings(slots);
  for (;;) {
    const slotsByClub = groupSlotsByClub(slots);
    let bestSwap: [number, number] | null = null;
    let bestCounts = current;
    for (let i = 0; i < occupiedSlots.length; i++) {
      for (let j = i + 1; j < occupiedSlots.length; j++) {
        const slotA = occupiedSlots[i];
        const slotB = occupiedSlots[j];
        const clubA = slots[slotA]?.clubId ?? -1;
        const clubB = slots[slotB]?.clubId ?? -1;
        if (clubA === clubB) continue;
        const counts = [...current];
        moveMeetings(counts, slotsByClub.get(clubA) ?? [], slotA, slotB);
        moveMeetings(counts, slotsByClub.get(clubB) ?? [], slotB, slotA);
        if (isLexLess(counts, bestCounts)) {
          bestCounts = counts;
          bestSwap = [slotA, slotB];
        }
      }
    }
    if (!bestSwap) return;
    swapItems(slots, bestSwap[0], bestSwap[1]);
    current = bestCounts;
  }
}

// Người ở ô `from` chuyển sang ô `to`: bỏ các lần gặp đồng đội tính từ `from`, thêm các lần tính từ `to`.
function moveMeetings(
  counts: number[],
  clubSlots: number[],
  from: number,
  to: number,
): void {
  for (const other of clubSlots) {
    if (other === from) continue;
    counts[meetRound(from, other)] -= 1;
    counts[meetRound(to, other)] += 1;
  }
}

// counts[r] = số cặp người cùng CLB gặp nhau ở vòng r (index 0 bỏ trống).
function countTeammateMeetings(slots: (IDrawEntry | null)[]): number[] {
  const counts = new Array<number>(Math.log2(slots.length) + 1).fill(0);
  for (const clubSlots of groupSlotsByClub(slots).values()) {
    for (let i = 0; i < clubSlots.length; i++) {
      for (let j = i + 1; j < clubSlots.length; j++) {
        counts[meetRound(clubSlots[i], clubSlots[j])] += 1;
      }
    }
  }
  return counts;
}

function groupSlotsByClub(slots: (IDrawEntry | null)[]): Map<number, number[]> {
  const slotsByClub = new Map<number, number[]>();
  slots.forEach((entry, slot) => {
    if (!entry) return;
    const clubSlots = slotsByClub.get(entry.clubId);
    if (clubSlots) clubSlots.push(slot);
    else slotsByClub.set(entry.clubId, [slot]);
  });
  return slotsByClub;
}

function isLexLess(a: number[], b: number[]): boolean {
  for (let round = 1; round < a.length; round++) {
    if (a[round] !== b[round]) return a[round] < b[round];
  }
  return false;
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
