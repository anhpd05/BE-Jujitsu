import type { IMedalMatch } from '../athlete-profiles/types/athlete-profiles.types';
import {
  buildResults,
  rankByBtcPoints,
  type IMedalAdjustmentInput,
  type IResultCategory,
  type IResultPerson,
} from './results.utils';

// Trận đã xong: góc đỏ (red) thắng khi winner = 'RED'.
const match = (
  id: number,
  roundNumber: number,
  red: number | null,
  blue: number | null,
  winCorner: 'RED' | 'BLUE' | null,
  extra: Partial<IMedalMatch> = {},
): IMedalMatch => ({
  id,
  roundNumber,
  status: winCorner ? 'FINISHED' : 'SCHEDULED',
  winCorner,
  resultType: winCorner ? 'DECISION' : null,
  redRegistrationId: red,
  blueRegistrationId: blue,
  ...extra,
});

const person = (name: string, clubId: number, dob = '2000-05-01') => ({
  fullName: name,
  dob,
  clubId,
  clubName: `CLB ${clubId}`,
  clubShortName: `C${clubId}`,
  clubColor: '#fff',
});

const people = new Map<number, IResultPerson>([
  [11, person('An', 1)],
  [12, person('Bình', 2)],
  [13, person('Chi', 1)],
  [14, person('Dũng', 3, '1999-01-02')],
]);

const category = (
  over: Partial<IResultCategory> & Pick<IResultCategory, 'id' | 'matches'>,
): IResultCategory => ({
  name: `Nội dung ${over.id}`,
  disciplineId: 1,
  disciplineName: 'Hiện đại',
  gender: 'M',
  ageMin: 18,
  ageMax: null,
  type: 'INDIVIDUAL',
  bracketType: 'SINGLE_ELIMINATION',
  ...over,
});

// Tứ kết không có: bán kết 11–12 (11 thắng), 13–14 (14 thắng), chung kết 11–14 (14 thắng).
const finishedKo = [
  match(1, 1, 11, 12, 'RED'),
  match(2, 1, 13, 14, 'BLUE'),
  match(3, 2, 11, 14, 'BLUE'),
];

describe('buildResults', () => {
  it('dựng bục: vàng, bạc, hai đồng, kèm năm sinh và nhãn lứa tuổi', () => {
    const r = buildResults([category({ id: 7, matches: finishedKo })], people);
    expect(r.categoryCount).toBe(1);
    expect(r.podiums).toHaveLength(1);
    const p = r.podiums[0];
    expect(p.categoryId).toBe(7);
    expect(p.ageGroup).toBe('O18');
    expect(p.gold).toEqual({
      registrationId: 14,
      name: 'Dũng',
      unit: 'CLB 3',
      unitId: 3,
      year: '1999',
    });
    expect(p.silver?.name).toBe('An');
    expect(p.bronze.map((b) => b.name).sort()).toEqual(['Bình', 'Chi']);
  });

  it('bảng tổng sắp: tính từ mọi bục, xếp vàng rồi bạc rồi đồng', () => {
    const r = buildResults([category({ id: 7, matches: finishedKo })], people);
    expect(
      r.tally.map((t) => [t.name, t.gold, t.silver, t.bronze, t.total]),
    ).toEqual([
      ['CLB 3', 1, 0, 0, 1],
      ['CLB 1', 0, 1, 1, 2],
      ['CLB 2', 0, 0, 1, 1],
    ]);
  });

  it('chung kết chưa xong thì hạng mục chưa có bục', () => {
    const r = buildResults(
      [
        category({
          id: 7,
          matches: [match(1, 1, 11, 12, 'RED'), match(3, 2, 11, null, null)],
        }),
      ],
      people,
    );
    expect(r.podiums).toEqual([]);
    expect(r.tally).toEqual([]);
    expect(r.categoryCount).toBe(1);
  });

  it('hạng mục đội vào unsupported, không có bục', () => {
    const r = buildResults(
      [category({ id: 8, type: 'TEAM', matches: finishedKo })],
      people,
    );
    expect(r.podiums).toEqual([]);
    expect(r.unsupported).toEqual([
      { name: 'Nội dung 8', why: expect.stringContaining('đội') },
    ]);
  });

  it('đếm trận WO đã xong của hạng mục', () => {
    const r = buildResults(
      [
        category({
          id: 7,
          matches: [
            ...finishedKo.slice(0, 2),
            match(3, 2, 11, 14, 'BLUE', { resultType: 'WALKOVER' }),
          ],
        }),
      ],
      people,
    );
    expect(r.walkovers).toEqual([
      { categoryId: 7, category: 'Nội dung 7', count: 1 },
    ]);
  });

  it('vòng tròn: hạng nhất, nhì, ba theo số trận thắng', () => {
    const r = buildResults(
      [
        category({
          id: 9,
          bracketType: 'ROUND_ROBIN',
          matches: [
            match(1, 1, 11, 12, 'RED'),
            match(2, 2, 11, 13, 'RED'),
            match(3, 3, 12, 13, 'RED'),
          ],
        }),
      ],
      people,
    );
    const p = r.podiums[0];
    expect(p.roundRobin).toBe(true);
    expect([p.gold?.name, p.silver?.name, p.bronze[0].name]).toEqual([
      'An',
      'Bình',
      'Chi',
    ]);
  });

  it('hồ sơ không tìm thấy: vẫn hiện bục nhưng không vào tổng sắp', () => {
    const r = buildResults(
      [category({ id: 7, matches: finishedKo })],
      new Map([[14, person('Dũng', 3)]]),
    );
    expect(r.podiums[0].silver?.name).toBe('Hồ sơ #11');
    expect(r.tally.map((t) => t.name)).toEqual(['CLB 3']);
  });
});

// Điều chỉnh của BTC: mặc định được xét, không điểm, không quyết định.
const adjust = (
  registrationId: number,
  over: Partial<IMedalAdjustmentInput> = {},
): IMedalAdjustmentInput => ({
  registrationId,
  eligible: true,
  btcPoints: null,
  decision: null,
  ...over,
});

// Vòng tròn 11, 12, 13 đã đấu xong: 11 thắng 2, 12 thắng 1, 13 thua cả hai.
const roundRobin = [
  match(1, 1, 11, 12, 'RED'),
  match(2, 2, 11, 13, 'RED'),
  match(3, 3, 12, 13, 'RED'),
];

describe('buildResults với điều chỉnh của BTC', () => {
  it('không xét huy chương: ô vàng để trống, người khác không được đôn lên, tổng sắp bỏ huy chương đó', () => {
    const r = buildResults(
      [
        category({
          id: 7,
          matches: finishedKo,
          adjustments: [adjust(14, { eligible: false })],
        }),
      ],
      people,
    );
    const p = r.podiums[0];
    expect(p.gold).toBeNull();
    expect(p.silver?.name).toBe('An');
    expect(r.tally.find((t) => t.unitId === 3)).toBeUndefined();
  });

  it('quyết định không trao cũng bỏ trống ô; miễn trừ (WAIVED) không đổi kết quả', () => {
    const r = buildResults(
      [
        category({
          id: 7,
          matches: finishedKo,
          adjustments: [
            adjust(12, { decision: 'NONE' }),
            adjust(11, { decision: 'WAIVED' }),
          ],
        }),
      ],
      people,
    );
    const p = r.podiums[0];
    expect(p.silver?.name).toBe('An');
    expect(p.bronze.map((b) => b.name)).toEqual(['Chi']);
  });

  it('hạng mục chưa đấu xong thì vẫn chưa có bục dù có điều chỉnh', () => {
    const r = buildResults(
      [
        category({
          id: 7,
          matches: [match(1, 1, 11, 12, 'RED'), match(3, 2, 11, null, null)],
          adjustments: [adjust(11, { eligible: false })],
        }),
      ],
      people,
    );
    expect(r.podiums).toEqual([]);
  });

  it('vòng tròn: điểm BTC xếp lại hạng', () => {
    const r = buildResults(
      [
        category({
          id: 9,
          bracketType: 'ROUND_ROBIN',
          matches: roundRobin,
          adjustments: [
            adjust(11, { btcPoints: 5 }),
            adjust(12, { btcPoints: 9 }),
            adjust(13, { btcPoints: 7 }),
          ],
        }),
      ],
      people,
    );
    const p = r.podiums[0];
    expect([p.gold?.name, p.silver?.name, p.bronze[0].name]).toEqual([
      'Bình',
      'Chi',
      'An',
    ]);
  });
});

describe('rankByBtcPoints', () => {
  const medals = new Map([
    [11, 'GOLD' as const],
    [12, 'SILVER' as const],
    [13, 'BRONZE' as const],
  ]);

  it('bằng điểm thì giữ thứ tự theo kết quả thi đấu', () => {
    const ranked = rankByBtcPoints(medals, 'ROUND_ROBIN', [
      adjust(13, { btcPoints: 4 }),
      adjust(12, { btcPoints: 4 }),
      adjust(11, { btcPoints: 1 }),
    ]);
    expect([...ranked]).toEqual([
      [12, 'GOLD'],
      [13, 'SILVER'],
      [11, 'BRONZE'],
    ]);
  });

  it('loại trực tiếp hoặc không có điểm thì giữ nguyên', () => {
    const points = [adjust(13, { btcPoints: 9 })];
    expect(rankByBtcPoints(medals, 'SINGLE_ELIMINATION', points)).toEqual(
      medals,
    );
    expect(rankByBtcPoints(medals, 'ROUND_ROBIN', [adjust(13)])).toEqual(
      medals,
    );
  });
});
