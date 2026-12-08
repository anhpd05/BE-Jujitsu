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

type Slots = (number | null)[];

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
  slots: Slots,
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
function countTeammateMeetings(slots: Slots, entries: IDrawEntry[]): number[] {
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

// Cận dưới số cặp đồng đội gặp nhau ở từng vòng: CLB g người rải đều nhất trên B khối cỡ 2^r thì số cặp trong cùng
// khối là rem·C(q+1, 2) + (B − rem)·C(q, 2) với q = ⌊g/B⌋, rem = g mod B; số cặp gặp ở vòng r = hiệu hai mức liền nhau.
function getMinimumMeetings(clubSizes: number[], size: number): number[] {
  const pairsWithinBlocks = (round: number) => {
    const blockCount = size / 2 ** round;
    return clubSizes.reduce((total, clubSize) => {
      const quotient = Math.floor(clubSize / blockCount);
      const remainder = clubSize % blockCount;
      return (
        total +
        (remainder * (quotient + 1) * quotient) / 2 +
        ((blockCount - remainder) * quotient * (quotient - 1)) / 2
      );
    }, 0);
  };
  const counts = [0];
  for (let round = 1; round <= Math.log2(size); round++) {
    counts.push(pairsWithinBlocks(round) - pairsWithinBlocks(round - 1));
  }
  return counts;
}

// Người được BYE = người đứng cạnh ô trống trong cặp vòng 1.
function getByeReceivers(slots: Slots): number[] {
  const receivers: number[] = [];
  for (let slot = 0; slot < slots.length; slot += 2) {
    const red = slots[slot];
    const blue = slots[slot + 1];
    if ((red === null) !== (blue === null)) receivers.push(red ?? blue ?? -1);
  }
  return receivers;
}

// Cặp người gặp nhau ở vòng 1, dạng "nhỏ-lớn".
function getFirstRoundPairs(slots: Slots): string[] {
  const pairs: string[] = [];
  for (let slot = 0; slot < slots.length; slot += 2) {
    const red = slots[slot];
    const blue = slots[slot + 1];
    if (red !== null && blue !== null) {
      pairs.push([red, blue].sort((a, b) => a - b).join('-'));
    }
  }
  return pairs;
}

// Hình dạng sơ đồ bỏ qua phép lật nhánh: mỗi khối viết hai nửa theo thứ tự chuỗi tăng dần.
function toBracketShape(
  slots: Slots,
  start = 0,
  length = slots.length,
): string {
  if (length === 1) return slots[start] === null ? '_' : String(slots[start]);
  const halves = [
    toBracketShape(slots, start, length / 2),
    toBracketShape(slots, start + length / 2, length / 2),
  ].sort();
  return `(${halves[0]},${halves[1]})`;
}

// Hình dạng đúng của mọi sơ đồ KO: đủ người, đúng số BYE, không cặp BYE–BYE, BYE chia đều hai nửa của mọi khối.
function expectValidBracket(slots: Slots, entries: IDrawEntry[]): void {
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
function expectPairsMeetOnlyInFinal(slots: Slots, entries: IDrawEntry[]): void {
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
): Slots[] {
  return Array.from({ length: drawCount }, (_, index) =>
    drawKnockoutSlots(entries, avoidSameClub, createSeededRandom(index + 1)),
  );
}

function permutations(items: number[]): number[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(
      (rest) => [item, ...rest],
    ),
  );
}

function isLexLess(a: number[], b: number[]): boolean {
  const round = a.findIndex((value, index) => value !== b[index]);
  return round !== -1 && a[round] < b[round];
}

/**
 * Oracle, định nghĩa của "bốc chuẩn": liệt kê mọi cách xếp người vào các ô có người của cấu trúc BYE chuẩn (b ô cuối
 * của quadrantOrder), giữ các cách có số cặp đồng đội gặp nhau nhỏ nhất theo thứ tự từ điển (không tách CLB thì giữ
 * hết). Bốc chuẩn = chọn đều một cách trong danh sách rồi lật nhánh, nên xác suất đúng của mọi sự kiện không đổi khi
 * lật (ai được BYE, ai gặp ai ở vòng 1, hình dạng sơ đồ) đếm thẳng được từ danh sách. Không dùng code của utils.
 */
function enumerateValidBrackets(
  entries: IDrawEntry[],
  avoidSameClub: boolean,
): Slots[] {
  const size = getBracketSize(entries.length);
  const byeSlots = new Set(quadrantOrder(size).slice(entries.length));
  const openSlots = [...Array(size).keys()].filter(
    (slot) => !byeSlots.has(slot),
  );
  let best: number[] | null = null;
  let valid: Slots[] = [];
  for (const order of permutations(
    entries.map((entry) => entry.registrationId),
  )) {
    const slots: Slots = new Array(size).fill(null);
    order.forEach((id, index) => (slots[openSlots[index]] = id));
    const counts = avoidSameClub ? countTeammateMeetings(slots, entries) : [];
    if (!best || isLexLess(counts, best)) {
      best = counts;
      valid = [];
    }
    if (!isLexLess(best, counts)) valid.push(slots);
  }
  return valid;
}

// Xác suất đúng của từng giá trị `keysOf(sơ đồ)` khi chọn đều một sơ đồ hợp lệ.
function getExactProbabilities(
  brackets: Slots[],
  keysOf: (slots: Slots) => string[],
): Map<string, number> {
  const probabilities = new Map<string, number>();
  for (const slots of brackets) {
    for (const key of keysOf(slots)) {
      probabilities.set(
        key,
        (probabilities.get(key) ?? 0) + 1 / brackets.length,
      );
    }
  }
  return probabilities;
}

function countKeys(
  draws: Slots[],
  keysOf: (slots: Slots) => string[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const slots of draws) {
    for (const key of keysOf(slots)) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

// Số lần một sự kiện xác suất `probability` xảy ra trong `drawCount` lần bốc lệch kỳ vọng không quá 4,5 độ lệch chuẩn
// nhị thức (seed cố định nên kết quả không đổi giữa các lần chạy).
function expectBinomialCount(
  count: number,
  drawCount: number,
  probability: number,
): void {
  const expected = drawCount * probability;
  expect(Math.abs(count - expected)).toBeLessThanOrEqual(
    4.5 * Math.sqrt(expected * (1 - probability)) + 1e-9,
  );
}

// Kiểm định chi-square cho phân bố một giá trị mỗi lần bốc (hình dạng sơ đồ): thống kê ≤ df + 4·√(2·df), tức lệch
// cỡ p < 10⁻⁴. Bắt được lệch nhỏ rải trên nhiều giá trị mà phép so từng giá trị bỏ sót.
function expectChiSquareFits(
  observed: Map<string, number>,
  exact: Map<string, number>,
  drawCount: number,
): void {
  let statistic = 0;
  for (const [key, probability] of exact) {
    const expected = drawCount * probability;
    statistic += ((observed.get(key) ?? 0) - expected) ** 2 / expected;
  }
  const degrees = exact.size - 1;
  expect(statistic).toBeLessThanOrEqual(degrees + 4 * Math.sqrt(2 * degrees));
}

// Không có giá trị ngoài oracle; tần suất mỗi giá trị khớp xác suất đúng.
function expectFrequenciesMatch(
  observed: Map<string, number>,
  exact: Map<string, number>,
  drawCount: number,
): void {
  expect([...observed.keys()].filter((key) => !exact.has(key))).toEqual([]);
  for (const [key, probability] of exact) {
    expectBinomialCount(observed.get(key) ?? 0, drawCount, probability);
  }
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

describe('drawKnockoutSlots: tỉ lệ đúng bằng oracle (mọi sơ đồ hợp lệ như nhau)', () => {
  const DRAW_COUNT = 4000;
  const cases: Array<[string, number[], boolean]> = [
    ['A2 B2 C1', [2, 2, 1], true],
    ['A2 B2 C2 D1', [2, 2, 2, 1], true],
    ['A3 B2 C1', [3, 2, 1], true],
    ['A4 B2 C1', [4, 2, 1], true],
    ['A2 + 5 CLB 1 người', [2, 1, 1, 1, 1, 1], true],
    ['không tách CLB, A3 B3', [3, 3], false],
    // Hai ca dưới phân biệt được cách chọn đúng trọng số số cách xếp với cách chọn đều các cách chia ở mỗi nút.
    ['A5 + 2 CLB 1 người', [5, 1, 1], true],
    ['A3 + 2 CLB 1 người', [3, 1, 1], true],
  ];
  // Bốc và liệt kê một lần cho mỗi ca, ba nhóm ca dưới dùng chung.
  const memoize = <T>(compute: (name: string) => T) => {
    const cache = new Map<string, T>();
    return (name: string) => {
      const cached = cache.get(name);
      if (cached !== undefined) return cached;
      const value = compute(name);
      cache.set(name, value);
      return value;
    };
  };
  const caseOf = (name: string) => {
    const found = cases.find((item) => item[0] === name);
    if (!found) throw new Error(`Không có ca ${name}`);
    return { entries: buildEntries(found[1]), avoidSameClub: found[2] };
  };
  const getDraws = memoize((name) => {
    const { entries, avoidSameClub } = caseOf(name);
    return drawWithSeeds(entries, avoidSameClub, DRAW_COUNT);
  });
  const getValid = memoize((name) => {
    const { entries, avoidSameClub } = caseOf(name);
    return enumerateValidBrackets(entries, avoidSameClub);
  });
  const byeOf = (slots: Slots) => getByeReceivers(slots).map(String);
  const shapeOf = (slots: Slots) => [toBracketShape(slots)];

  it.each(cases)(
    '%s: mỗi hình dạng sơ đồ hợp lệ ra với tần suất đúng (từng hình dạng và chi-square), không ra sơ đồ sai luật',
    (name) => {
      const observed = countKeys(getDraws(name), shapeOf);
      const exact = getExactProbabilities(getValid(name), shapeOf);
      expectFrequenciesMatch(observed, exact, DRAW_COUNT);
      expectChiSquareFits(observed, exact, DRAW_COUNT);
    },
  );

  it.each(cases)(
    '%s: tỉ lệ được BYE của từng người đúng bằng oracle',
    (name) => {
      expectFrequenciesMatch(
        countKeys(getDraws(name), byeOf),
        getExactProbabilities(getValid(name), byeOf),
        DRAW_COUNT,
      );
    },
  );

  it.each(cases)(
    '%s: tỉ lệ từng cặp gặp nhau ở vòng 1 đúng bằng oracle',
    (name) => {
      expectFrequenciesMatch(
        countKeys(getDraws(name), getFirstRoundPairs),
        getExactProbabilities(getValid(name), getFirstRoundPairs),
        DRAW_COUNT,
      );
    },
  );

  it('oracle: A2 B2 C2 D1 thì D không bao giờ được BYE (được BYE thì không tách hết ba cặp); A2 B2 C1 thì C được BYE 1/3', () => {
    expect(getExactProbabilities(getValid('A2 B2 C2 D1'), byeOf).get('7')).toBe(
      undefined,
    );
    expect(
      getExactProbabilities(getValid('A2 B2 C1'), byeOf).get('5'),
    ).toBeCloseTo(1 / 3, 10);
  });
});

describe('drawKnockoutSlots: chia nhánh', () => {
  it('n từ 2 đến 64, cả hai chế độ: đủ người, đúng số BYE, không cặp BYE–BYE, BYE chia đều mọi khối', () => {
    for (let count = 2; count <= 64; count++) {
      const entries = buildEntries(
        buildRandomClubSizes(count, count, count, 3),
      );
      for (const avoidSameClub of [true, false]) {
        expectValidBracket(
          drawKnockoutSlots(entries, avoidSameClub, createSeededRandom(count)),
          entries,
        );
      }
    }
  });

  it('300 cấu hình (2–64 người, CLB 1–7 người): số cặp đồng đội gặp nhau ở mọi vòng bằng cận dưới, CLB 2 người chỉ gặp ở chung kết', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const clubSizes = buildRandomClubSizes(seed, 2, 64, 7);
      const entries = buildEntries(clubSizes);
      const slots = drawKnockoutSlots(
        entries,
        true,
        createSeededRandom(seed * 7),
      );
      expectValidBracket(slots, entries);
      expect(countTeammateMeetings(slots, entries)).toEqual(
        getMinimumMeetings(clubSizes, slots.length),
      );
      expectPairsMeetOnlyInFinal(slots, entries);
    }
  });

  it('CLB 2 người vẫn chỉ gặp ở chung kết khi có CLB 7 người (7, 2, 2, 2)', () => {
    const entries = buildEntries([7, 2, 2, 2]);
    for (const slots of drawWithSeeds(entries, true, 300)) {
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

  it('A, A, B: B không bao giờ được BYE (A–A vòng 1 tránh được)', () => {
    const entries = buildEntries([2, 1]);
    for (const slots of drawWithSeeds(entries, true, 300)) {
      expect(getByeReceivers(slots)).not.toContain(3);
      expect(findSameClubFirstRoundPairs(slots, toClubMap(entries))).toEqual(
        [],
      );
    }
  });

  it('cùng seed bốc hai lần ra cùng sơ đồ', () => {
    const entries = buildEntries([3, 2, 2, 1, 1]);
    expect(drawKnockoutSlots(entries, true, createSeededRandom(9))).toEqual(
      drawKnockoutSlots(entries, true, createSeededRandom(9)),
    );
  });
});

describe('drawKnockoutSlots: BYE, đầu nhánh, bốc lại', () => {
  it('CLB 1 người: mỗi VĐV được BYE đúng b/n (11 người, 5 BYE)', () => {
    const entries = buildEntries(new Array(11).fill(1));
    const byeCounts = countKeys(drawWithSeeds(entries, true, 1000), (slots) =>
      getByeReceivers(slots).map(String),
    );
    for (const entry of entries) {
      expectBinomialCount(
        byeCounts.get(String(entry.registrationId)) ?? 0,
        1000,
        5 / 11,
      );
    }
  });

  it('người được BYE vào góc đỏ hay góc xanh trận vòng 2 mỗi bên 1/2, kể cả khi không tách CLB', () => {
    const entries = buildEntries(new Array(7).fill(1));
    for (const avoidSameClub of [true, false]) {
      const redCount = drawWithSeeds(entries, avoidSameClub, 400).filter(
        (slots) =>
          buildKnockoutPlan(
            slots,
            entries.map((entry) => entry.registrationId),
          ).rounds[0].find((match) => match.status === 'BYE')?.nextCorner ===
          'RED',
      ).length;
      expectBinomialCount(redCount, 400, 1 / 2);
    }
  });

  it('ô đầu nhánh là ô ngẫu nhiên trong 16 ô: mỗi người 1/16 (11 người)', () => {
    const entries = buildEntries(new Array(11).fill(1));
    const firstSlotCounts = countKeys(
      drawWithSeeds(entries, true, 1500),
      (slots) => (slots[0] === null ? [] : [String(slots[0])]),
    );
    for (const entry of entries) {
      expectBinomialCount(
        firstSlotCounts.get(String(entry.registrationId)) ?? 0,
        1500,
        1 / 16,
      );
    }
  });

  it('CLB đông nhất ở ô đầu đúng tỉ lệ 3/16 (3 người trong 16 ô), cả hai chế độ', () => {
    const entries = buildEntries([3, 1, 1, 1, 1, 1, 1, 1, 1]);
    const clubAIds = new Set([1, 2, 3]);
    for (const avoidSameClub of [true, false]) {
      const atFirstSlot = drawWithSeeds(entries, avoidSameClub, 1000).filter(
        (slots) => slots[0] !== null && clubAIds.has(slots[0]),
      ).length;
      expectBinomialCount(atFirstSlot, 1000, 3 / 16);
    }
  });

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

  it('không tách CLB: mỗi cặp gặp nhau ở vòng 1 với xác suất 1/7, kể cả cặp cùng CLB (8 người)', () => {
    const pairCounts = countKeys(
      drawWithSeeds(buildEntries([4, 4]), false, 2000),
      getFirstRoundPairs,
    );
    expect(pairCounts.size).toBe(28);
    for (const count of pairCounts.values()) {
      expectBinomialCount(count, 2000, 1 / 7);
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
