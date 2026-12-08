import { BadRequestException } from '@nestjs/common';
import {
  buildKnockoutPlan,
  buildRoundRobinPlan,
  drawKnockoutSlots,
  drawRoundRobin,
  findSameClubFirstRoundPairs,
  getBracketSize,
  meetRound,
  quadrantOrder,
} from './brackets.utils';
import type { IDrawEntry } from './types/brackets.types';

// PRNG mulberry32 có seed: mọi ca bốc thăm lặp lại được, ngưỡng thống kê cố định.
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// clubSizes[c] = số người của CLB c + 1; registrationId tăng từ 1 theo thứ tự CLB.
function buildEntries(clubSizes: number[]): IDrawEntry[] {
  const entries: IDrawEntry[] = [];
  clubSizes.forEach((count, index) => {
    for (let k = 0; k < count; k++) {
      entries.push({ registrationId: entries.length + 1, clubId: index + 1 });
    }
  });
  return entries;
}

// Cấu hình ngẫu nhiên: tổng `minCount`..`maxCount` người, mỗi CLB 1..`maxPerClub` người.
function buildRandomClubSizes(
  seed: number,
  minCount: number,
  maxCount: number,
  maxPerClub: number,
): number[] {
  const random = createSeededRandom(seed);
  let remaining = minCount + Math.floor(random() * (maxCount - minCount + 1));
  const sizes: number[] = [];
  while (remaining > 0) {
    const size = Math.min(remaining, 1 + Math.floor(random() * maxPerClub));
    sizes.push(size);
    remaining -= size;
  }
  return sizes;
}

function toClubMap(entries: IDrawEntry[]): Map<number, number> {
  return new Map(entries.map((entry) => [entry.registrationId, entry.clubId]));
}

// Ô của từng CLB trong sơ đồ.
function getClubSlots(
  slots: (number | null)[],
  entries: IDrawEntry[],
): Map<number, number[]> {
  const clubByRegistration = toClubMap(entries);
  const result = new Map<number, number[]>();
  slots.forEach((id, slot) => {
    if (id === null) return;
    const clubId = clubByRegistration.get(id) ?? -1;
    result.set(clubId, [...(result.get(clubId) ?? []), slot]);
  });
  return result;
}

// counts[r] = số cặp cùng CLB gặp nhau ở vòng r; đếm thẳng mọi cặp ô, không dùng code của utils.
function countTeammateMeetings(
  slots: (number | null)[],
  entries: IDrawEntry[],
): number[] {
  const counts = new Array<number>(Math.log2(slots.length) + 1).fill(0);
  for (const clubSlots of getClubSlots(slots, entries).values()) {
    for (let i = 0; i < clubSlots.length; i++) {
      for (let j = i + 1; j < clubSlots.length; j++) {
        counts[meetRound(clubSlots[i], clubSlots[j])] += 1;
      }
    }
  }
  return counts;
}

// Người được BYE = người đứng cạnh ô trống trong cặp vòng 1.
function getByeReceivers(slots: (number | null)[]): number[] {
  const receivers: number[] = [];
  for (let slot = 0; slot < slots.length; slot += 2) {
    const red = slots[slot];
    const blue = slots[slot + 1];
    if ((red === null) !== (blue === null)) receivers.push(red ?? blue ?? -1);
  }
  return receivers;
}

// Hình dạng đúng của mọi sơ đồ KO: đủ người, đúng số BYE, không cặp BYE–BYE, BYE chia đều hai nửa của mọi khối.
function expectValidBracket(
  slots: (number | null)[],
  entries: IDrawEntry[],
): void {
  const size = getBracketSize(entries.length);
  expect(slots).toHaveLength(size);
  const placed = slots.filter((id) => id !== null).sort((a, b) => a - b);
  expect(placed).toEqual(entries.map((entry) => entry.registrationId));
  for (let slot = 0; slot < size; slot += 2) {
    expect(slots[slot] === null && slots[slot + 1] === null).toBe(false);
  }
  for (let block = 2; block <= size; block *= 2) {
    for (let start = 0; start < size; start += block) {
      const countByes = (from: number) =>
        slots.slice(from, from + block / 2).filter((id) => id === null).length;
      expect(
        Math.abs(countByes(start) - countByes(start + block / 2)),
      ).toBeLessThanOrEqual(1);
    }
  }
}

// Mọi CLB đúng 2 người gặp nhau ở chung kết (hai nửa nhánh).
function expectPairsMeetOnlyInFinal(
  slots: (number | null)[],
  entries: IDrawEntry[],
): void {
  const finalRound = Math.log2(slots.length);
  for (const clubSlots of getClubSlots(slots, entries).values()) {
    if (clubSlots.length === 2) {
      expect(meetRound(clubSlots[0], clubSlots[1])).toBe(finalRound);
    }
  }
}

function drawWithSeeds(
  entries: IDrawEntry[],
  avoidSameClub: boolean,
  drawCount: number,
): (number | null)[][] {
  return Array.from({ length: drawCount }, (_, index) =>
    drawKnockoutSlots(entries, avoidSameClub, createSeededRandom(index + 1)),
  );
}

describe('quadrantOrder, meetRound, getBracketSize', () => {
  it('quadrantOrder rải ô theo đảo bit', () => {
    expect(quadrantOrder(8)).toEqual([0, 4, 2, 6, 1, 5, 3, 7]);
    expect(quadrantOrder(16)).toEqual([
      0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15,
    ]);
  });

  it('meetRound ra vòng hai ô gặp nhau', () => {
    expect(meetRound(0, 1)).toBe(1);
    expect(meetRound(0, 3)).toBe(2);
    expect(meetRound(5, 7)).toBe(2);
    expect(meetRound(0, 4)).toBe(3);
    expect(meetRound(3, 12)).toBe(4);
  });

  it('getBracketSize lấy lũy thừa 2 nhỏ nhất đủ chỗ', () => {
    expect([2, 3, 4, 5, 8, 9, 16, 17].map(getBracketSize)).toEqual([
      2, 4, 4, 8, 8, 16, 16, 32,
    ]);
  });
});

describe('drawKnockoutSlots: sơ đồ và BYE', () => {
  it('n từ 2 đến 64, cả hai chế độ: đủ người, đúng số BYE, không cặp BYE–BYE, BYE chia đều mọi khối', () => {
    for (let count = 2; count <= 64; count++) {
      const entries = buildEntries(
        buildRandomClubSizes(count, count, count, 3),
      );
      for (const avoidSameClub of [true, false]) {
        const slots = drawKnockoutSlots(
          entries,
          avoidSameClub,
          createSeededRandom(count),
        );
        expectValidBracket(slots, entries);
      }
    }
  });

  it('cùng seed bốc hai lần ra cùng sơ đồ', () => {
    const entries = buildEntries([3, 2, 2, 1, 1]);
    expect(drawKnockoutSlots(entries, true, createSeededRandom(9))).toEqual(
      drawKnockoutSlots(entries, true, createSeededRandom(9)),
    );
  });

  it('CLB 1 người: mỗi VĐV được BYE xấp xỉ b/n (11 người, 5 BYE, 2000 lần)', () => {
    const entries = buildEntries(new Array(11).fill(1));
    const byeCounts = new Map<number, number>();
    for (const slots of drawWithSeeds(entries, true, 2000)) {
      for (const id of getByeReceivers(slots)) {
        byeCounts.set(id, (byeCounts.get(id) ?? 0) + 1);
      }
    }
    for (const entry of entries) {
      const count = byeCounts.get(entry.registrationId) ?? 0;
      // Kỳ vọng 2000 × 5 / 11 ≈ 909 lần.
      expect(count).toBeGreaterThanOrEqual(820);
      expect(count).toBeLessThanOrEqual(1000);
    }
  });

  it('người được BYE rơi cả góc đỏ lẫn góc xanh của trận vòng 2, kể cả khi không tách CLB', () => {
    const entries = buildEntries(new Array(7).fill(1));
    for (const avoidSameClub of [true, false]) {
      let red = 0;
      let blue = 0;
      for (const slots of drawWithSeeds(entries, avoidSameClub, 400)) {
        const plan = buildKnockoutPlan(
          slots,
          entries.map((entry) => entry.registrationId),
        );
        const byeMatch = plan.rounds[0].find((match) => match.status === 'BYE');
        if (byeMatch?.nextCorner === 'RED') red += 1;
        else blue += 1;
      }
      expect(red).toBeGreaterThan(140);
      expect(blue).toBeGreaterThan(140);
    }
  });

  it('A, A, B: B không bao giờ được BYE (A–A vòng 1 tránh được)', () => {
    const entries = buildEntries([2, 1]);
    for (const slots of drawWithSeeds(entries, true, 500)) {
      expect(getByeReceivers(slots)).not.toContain(3);
      expect(findSameClubFirstRoundPairs(slots, toClubMap(entries))).toEqual(
        [],
      );
    }
  });
});

describe('drawKnockoutSlots: tách CLB', () => {
  it('A2 B2 C1 và A2 B2 C2 D1: hai người cùng CLB ở hai nửa nhánh, chỉ gặp nhau ở chung kết', () => {
    // A2 B2 C2 D1 là ca thuật toán gốc của mma-be sai khi D được BYE.
    for (const clubSizes of [
      [2, 2, 1],
      [2, 2, 2, 1],
    ]) {
      const entries = buildEntries(clubSizes);
      for (const slots of drawWithSeeds(entries, true, 500)) {
        expectPairsMeetOnlyInFinal(slots, entries);
      }
    }
  });

  it('300 cấu hình ngẫu nhiên (2–40 người, CLB ≤ 2 người): mọi CLB 2 người chỉ gặp nhau ở chung kết', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const entries = buildEntries(buildRandomClubSizes(seed, 2, 40, 2));
      const slots = drawKnockoutSlots(
        entries,
        true,
        createSeededRandom(seed * 31),
      );
      expectValidBracket(slots, entries);
      expectPairsMeetOnlyInFinal(slots, entries);
    }
  });

  it('4 người cùng CLB trong 12 người: mỗi người một phần tư nhánh', () => {
    const entries = buildEntries([4, 2, 2, 1, 1, 1, 1]);
    for (const slots of drawWithSeeds(entries, true, 200)) {
      const clubSlots = getClubSlots(slots, entries).get(1) ?? [];
      expect(new Set(clubSlots.map((slot) => Math.floor(slot / 4))).size).toBe(
        4,
      );
    }
  });

  it('A3 B3 C2 D2: không cặp cùng CLB ở vòng 1', () => {
    const entries = buildEntries([3, 3, 2, 2]);
    for (const slots of drawWithSeeds(entries, true, 500)) {
      expect(findSameClubFirstRoundPairs(slots, toClubMap(entries))).toEqual(
        [],
      );
    }
  });

  it('CLB quá nửa nhánh: số cặp vòng 1 cùng CLB đúng mức tối thiểu max(0, F − size/2)', () => {
    const allSameClub = buildEntries([4]);
    expect(
      findSameClubFirstRoundPairs(
        drawKnockoutSlots(allSameClub, true, createSeededRandom(4)),
        toClubMap(allSameClub),
      ),
    ).toHaveLength(2);

    for (let seed = 1; seed <= 300; seed++) {
      const clubSizes = buildRandomClubSizes(seed, 2, 32, 6);
      const entries = buildEntries(clubSizes);
      const slots = drawKnockoutSlots(
        entries,
        true,
        createSeededRandom(seed * 7),
      );
      expectValidBracket(slots, entries);
      expect(
        findSameClubFirstRoundPairs(slots, toClubMap(entries)),
      ).toHaveLength(Math.max(0, Math.max(...clubSizes) - slots.length / 2));
    }
  });

  it('ca nhỏ: vector đồng đội bằng phương án tốt nhất tìm vét cạn trên mọi cách xếp', () => {
    const permutations = (items: number[]): number[][] =>
      items.length <= 1
        ? [items]
        : items.flatMap((item, index) =>
            permutations([
              ...items.slice(0, index),
              ...items.slice(index + 1),
            ]).map((rest) => [item, ...rest]),
          );
    const isLexLess = (a: number[], b: number[]) => {
      const round = a.findIndex((value, index) => value !== b[index]);
      return round !== -1 && a[round] < b[round];
    };

    for (const clubSizes of [
      [2, 2, 1],
      [2, 2, 2, 1],
      [3, 3, 1],
      [2, 1, 1, 1, 1],
      [3, 2, 2],
      [4, 2, 1],
      [3, 1, 1, 1],
    ]) {
      const entries = buildEntries(clubSizes);
      const size = getBracketSize(entries.length);
      // Ô BYE cố định theo cấu trúc (b ô cuối của quadrantOrder); vét cạn mọi cách xếp người vào các ô còn lại.
      const byeSlots = new Set(quadrantOrder(size).slice(entries.length));
      const freeSlots = [...Array(size).keys()].filter(
        (slot) => !byeSlots.has(slot),
      );
      let best: number[] | null = null;
      for (const order of permutations(
        entries.map((entry) => entry.registrationId),
      )) {
        const slots: (number | null)[] = new Array(size).fill(null);
        order.forEach((id, index) => (slots[freeSlots[index]] = id));
        const counts = countTeammateMeetings(slots, entries);
        if (!best || isLexLess(counts, best)) best = counts;
      }
      for (const slots of drawWithSeeds(entries, true, 20)) {
        expect(countTeammateMeetings(slots, entries)).toEqual(best);
      }
    }
  });
});

describe('drawKnockoutSlots: bốc lại', () => {
  it('bốc lại cùng danh sách ra sơ đồ khác mà vẫn giữ luật tách CLB', () => {
    const entries = buildEntries([2, 2, 2, 2]);
    const draws = drawWithSeeds(entries, true, 15);
    expect(
      new Set(draws.map((slots) => slots.join(','))).size,
    ).toBeGreaterThanOrEqual(10);
    for (const slots of draws) {
      expect(findSameClubFirstRoundPairs(slots, toClubMap(entries))).toEqual(
        [],
      );
      expectPairsMeetOnlyInFinal(slots, entries);
    }
  });

  it('không tách CLB: mỗi cặp gặp nhau ở vòng 1 xấp xỉ đều, kể cả cặp cùng CLB (8 người, 3500 lần)', () => {
    const entries = buildEntries([4, 4]);
    const pairCounts = new Map<string, number>();
    for (const slots of drawWithSeeds(entries, false, 3500)) {
      for (let slot = 0; slot < slots.length; slot += 2) {
        const key = [slots[slot], slots[slot + 1]].sort().join('-');
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      }
    }
    expect(pairCounts.size).toBe(28);
    for (const count of pairCounts.values()) {
      // Mỗi lần bốc một cặp cho trước gặp nhau ở vòng 1 với xác suất 1/7: kỳ vọng 500 lần.
      expect(count).toBeGreaterThanOrEqual(425);
      expect(count).toBeLessThanOrEqual(575);
    }
  });
});

describe('drawKnockoutSlots: không CLB nào cố định ở đầu nhánh', () => {
  it('ô đầu nhánh chia đều theo người (11 người, 2000 lần)', () => {
    const entries = buildEntries(new Array(11).fill(1));
    const firstSlotCounts = new Map<number, number>();
    for (const slots of drawWithSeeds(entries, true, 2000)) {
      const first = slots[0];
      if (first !== null) {
        firstSlotCounts.set(first, (firstSlotCounts.get(first) ?? 0) + 1);
      }
    }
    // Ô đầu là một ô ngẫu nhiên trong 16 ô: mỗi người kỳ vọng 2000 / 16 = 125 lần.
    for (const entry of entries) {
      const count = firstSlotCounts.get(entry.registrationId) ?? 0;
      expect(count).toBeGreaterThanOrEqual(88);
      expect(count).toBeLessThanOrEqual(162);
    }
  });

  it('CLB đông nhất ở ô đầu đúng tỉ lệ số người của nó, cả hai chế độ (A3 + 8 CLB 1 người)', () => {
    const entries = buildEntries([3, 1, 1, 1, 1, 1, 1, 1, 1]);
    const clubAIds = new Set([1, 2, 3]);
    for (const avoidSameClub of [true, false]) {
      const atFirstSlot = drawWithSeeds(entries, avoidSameClub, 2000).filter(
        (slots) => slots[0] !== null && clubAIds.has(slots[0]),
      ).length;
      // 3 người trong 16 ô: kỳ vọng 2000 × 3 / 16 = 375 lần.
      expect(atFirstSlot).toBeGreaterThanOrEqual(320);
      expect(atFirstSlot).toBeLessThanOrEqual(430);
    }
  });
});

describe('findSameClubFirstRoundPairs', () => {
  it('chỉ trả cặp vòng 1 hai người cùng CLB, bỏ qua cặp có BYE', () => {
    const clubs = new Map([
      [1, 10],
      [2, 10],
      [3, 20],
      [4, 10],
      [5, 20],
      [6, 30],
    ]);
    expect(
      findSameClubFirstRoundPairs([1, 2, 3, 4, 5, null, null, 6], clubs),
    ).toEqual([[1, 2]]);
  });
});

describe('drawRoundRobin, buildRoundRobinPlan', () => {
  const pairKeys = (rounds: Array<Array<[number, number]>>) =>
    rounds.flat().map((pair) => [...pair].sort((a, b) => a - b).join('-'));

  it('n = 2, 4, 5, 6: mọi cặp gặp đúng một lần, mỗi người tối đa một trận mỗi vòng', () => {
    for (const [count, roundCount] of [
      [2, 1],
      [4, 3],
      [5, 5],
      [6, 5],
    ]) {
      const rounds = drawRoundRobin(
        buildEntries(new Array(count).fill(1)),
        createSeededRandom(count),
      );
      expect(rounds).toHaveLength(roundCount);
      const keys = pairKeys(rounds);
      expect(keys).toHaveLength((count * (count - 1)) / 2);
      expect(new Set(keys).size).toBe(keys.length);
      for (const pairs of rounds) {
        const people = pairs.flat();
        expect(new Set(people).size).toBe(people.length);
      }
    }
  });

  it('bốc lại cho vòng 1 khác nhau', () => {
    const entries = buildEntries(new Array(6).fill(1));
    const firstRounds = new Set(
      Array.from({ length: 10 }, (_, index) =>
        pairKeys([drawRoundRobin(entries, createSeededRandom(index + 1))[0]])
          .sort()
          .join(','),
      ),
    );
    expect(firstRounds.size).toBeGreaterThan(1);
  });

  it('buildRoundRobinPlan: vòng từ 1, vị trí trong vòng, không trận kế', () => {
    const plan = buildRoundRobinPlan([
      [[1, 2]],
      [
        [2, 3],
        [1, 4],
      ],
    ]);
    expect(plan.rounds[1][1]).toEqual({
      roundNumber: 2,
      branchPosition: 1,
      redRegistrationId: 1,
      blueRegistrationId: 4,
      status: 'SCHEDULED',
      winCorner: null,
      nextBranchPosition: null,
      nextCorner: null,
    });
  });
});

describe('buildKnockoutPlan', () => {
  it('3 người [11, BYE, 13, 12]: trận BYE thắng sẵn, người BYE ngồi sẵn góc đỏ chung kết', () => {
    const plan = buildKnockoutPlan([11, null, 13, 12], [11, 12, 13]);
    expect(plan.rounds[0]).toEqual([
      expect.objectContaining({
        redRegistrationId: 11,
        blueRegistrationId: null,
        status: 'BYE',
        winCorner: 'RED',
        nextBranchPosition: 0,
        nextCorner: 'RED',
      }),
      expect.objectContaining({
        redRegistrationId: 13,
        blueRegistrationId: 12,
        status: 'SCHEDULED',
        winCorner: null,
        nextBranchPosition: 0,
        nextCorner: 'BLUE',
      }),
    ]);
    expect(plan.rounds[1]).toEqual([
      expect.objectContaining({
        roundNumber: 2,
        redRegistrationId: 11,
        blueRegistrationId: null,
        nextBranchPosition: null,
        nextCorner: null,
      }),
    ]);
  });

  it('BYE ở ô đầu của cặp (sau lật nhánh): người có mặt vẫn ở góc đỏ trận BYE, ngồi sẵn góc xanh chung kết', () => {
    const plan = buildKnockoutPlan([13, 12, null, 11], [11, 12, 13]);
    expect(plan.rounds[0][1]).toEqual(
      expect.objectContaining({
        redRegistrationId: 11,
        blueRegistrationId: null,
        status: 'BYE',
      }),
    );
    expect(plan.rounds[1][0]).toEqual(
      expect.objectContaining({
        redRegistrationId: null,
        blueRegistrationId: 11,
      }),
    );
  });

  it('mọi sơ đồ bốc được (2–40 người, hai chế độ): size − 1 trận, size − n trận BYE, người BYE ngồi sẵn vòng 2', () => {
    for (let count = 2; count <= 40; count++) {
      const entries = buildEntries(
        buildRandomClubSizes(count * 3, count, count, 3),
      );
      const ids = entries.map((entry) => entry.registrationId);
      for (const avoidSameClub of [true, false]) {
        const slots = drawKnockoutSlots(
          entries,
          avoidSameClub,
          createSeededRandom(count),
        );
        const plan = buildKnockoutPlan(slots, ids);
        const size = slots.length;
        expect(plan.rounds.flat()).toHaveLength(size - 1);
        const byeMatches = plan.rounds[0].filter(
          (match) => match.status === 'BYE',
        );
        expect(byeMatches).toHaveLength(size - count);
        for (const match of byeMatches) {
          const next = plan.rounds[1]?.[match.nextBranchPosition ?? -1];
          const seated =
            match.nextCorner === 'RED'
              ? next?.redRegistrationId
              : next?.blueRegistrationId;
          expect(seated).toBe(match.redRegistrationId);
        }
      }
    }
  });

  it.each([
    [
      'độ dài không phải cỡ nhánh (6 ô)',
      [1, 2, 3, null, 4, null],
      [1, 2, 3, 4],
    ],
    [
      'dư ô so với số người (8 ô cho 3 người)',
      [1, null, 2, null, 3, null, null, null],
      [1, 2, 3],
    ],
    ['có cặp hai ô BYE', [1, 2, 3, 4, 5, null, null, null], [1, 2, 3, 4, 5]],
    ['trùng người', [1, 2, 2, null], [1, 2, 3]],
    ['thiếu một người tham gia', [1, 2, 3, null], [1, 2, 3, 4]],
    ['có người không tham gia', [1, 2, 3, 9], [1, 2, 3, 4]],
  ])('ném INVALID_SLOTS khi %s', (_, slots, participantIds) => {
    expect(() => buildKnockoutPlan(slots, participantIds)).toThrow(
      new BadRequestException('INVALID_SLOTS'),
    );
  });
});

describe('ít hơn 2 người', () => {
  it.each([0, 1])(
    '%i người: bốc KO, bốc RR, dựng cây đều ném NOT_ENOUGH_ENTRIES',
    (count) => {
      const entries = buildEntries(new Array(count).fill(1));
      const notEnough = new BadRequestException('NOT_ENOUGH_ENTRIES');
      expect(() => drawKnockoutSlots(entries, true)).toThrow(notEnough);
      expect(() => drawRoundRobin(entries)).toThrow(notEnough);
      expect(() =>
        buildKnockoutPlan(
          [entries[0]?.registrationId ?? null, null],
          entries.map((entry) => entry.registrationId),
        ),
      ).toThrow(notEnough);
    },
  );
});
