import type {
  BracketType,
  CategoryGender,
  CategoryType,
} from '../categories/entities/category.entity';
import { formatAgeGroup } from '../categories/category-order';
import { categoryMedals } from '../athlete-profiles/athlete-profiles.service';
import type {
  IMedalMatch,
  Medal,
} from '../athlete-profiles/types/athlete-profiles.types';
import type { MedalDecision } from './entities/medal-adjustment.entity';
import type {
  IEventResults,
  IMedalTallyRow,
  IMedalist,
  IPodium,
} from './types/results.types';

// Hạng mục cùng các trận của nó, đủ để tính huy chương.
export interface IResultCategory {
  id: number;
  name: string;
  disciplineId: number;
  disciplineName: string;
  gender: CategoryGender | null;
  ageMin: number | null;
  ageMax: number | null;
  type: CategoryType;
  bracketType: BracketType;
  matches: readonly IMedalMatch[];
  // Điều chỉnh huy chương BTC đã lưu cho hạng mục; không có thì tính thuần theo trận.
  adjustments?: readonly IMedalAdjustmentInput[];
}

// Một dòng điều chỉnh huy chương của BTC (xem entity MedalAdjustment).
export interface IMedalAdjustmentInput {
  registrationId: number;
  eligible: boolean;
  btcPoints: number | null;
  decision: MedalDecision | null;
}

// Người ra sàn (id hồ sơ có trong trận) cùng CLB của họ.
export interface IResultPerson {
  fullName: string;
  dob: string | null;
  clubId: number;
  clubName: string;
  clubShortName: string;
  clubColor: string;
}

const TEAM_WHY =
  'Nội dung đội (Duo): API chưa hỗ trợ tính huy chương cho dạng đội.';

// Dựng bục trao giải và bảng tổng sắp từ các hạng mục đã nạp trận. Hạng mục chưa có vàng và bạc (chung kết chưa
// xong, vòng tròn còn trận) không có bục. Hạng mục đồng đội đi vào `unsupported`.
export function buildResults(
  categories: readonly IResultCategory[],
  people: ReadonlyMap<number, IResultPerson>,
): IEventResults {
  const podiums: IPodium[] = [];
  const tally = new Map<number, IMedalTallyRow>();
  const unsupported: IEventResults['unsupported'] = [];
  const walkovers: IEventResults['walkovers'] = [];

  const medalist = (id: number): IMedalist => {
    const p = people.get(id);
    if (!p)
      return {
        registrationId: id,
        name: `Hồ sơ #${id}`,
        unit: '',
        unitId: 0,
        year: '',
      };
    return {
      registrationId: id,
      name: p.fullName,
      unit: p.clubName,
      unitId: p.clubId,
      year: p.dob ? p.dob.slice(0, 4) : '',
    };
  };
  const count = (id: number, medal: Medal) => {
    const p = people.get(id);
    if (!p) return;
    const row = tally.get(p.clubId) ?? {
      unitId: p.clubId,
      name: p.clubName,
      shortName: p.clubShortName,
      color: p.clubColor,
      gold: 0,
      silver: 0,
      bronze: 0,
      total: 0,
    };
    if (medal === 'GOLD') row.gold++;
    else if (medal === 'SILVER') row.silver++;
    else row.bronze++;
    row.total++;
    tally.set(p.clubId, row);
  };

  for (const c of categories) {
    const wo = c.matches.filter(
      (m) => m.status === 'FINISHED' && m.resultType === 'WALKOVER',
    ).length;
    if (wo > 0)
      walkovers.push({ categoryId: c.id, category: c.name, count: wo });
    if (c.type === 'TEAM') {
      unsupported.push({ name: c.name, why: TEAM_WHY });
      continue;
    }
    const adjustments = c.adjustments ?? [];
    const ranked = rankByBtcPoints(
      categoryMedals(c.matches, c.bracketType),
      c.bracketType,
      adjustments,
    );
    // Chưa có vàng và bạc theo kết quả thi đấu thì hạng mục chưa xong, kể cả khi BTC đã bỏ trống ô đó.
    const finished = (medal: Medal) => [...ranked.values()].includes(medal);
    if (!finished('GOLD') || !finished('SILVER')) continue;
    const medals = withoutWithheld(ranked, adjustments);
    const idsOf = (medal: Medal) =>
      [...medals].filter(([, m]) => m === medal).map(([id]) => id);
    const [gold] = idsOf('GOLD');
    const [silver] = idsOf('SILVER');
    const bronze = idsOf('BRONZE');
    podiums.push({
      categoryId: c.id,
      name: c.name,
      disciplineId: c.disciplineId,
      disciplineName: c.disciplineName,
      gender: c.gender,
      ageGroup: formatAgeGroup(c.ageMin, c.ageMax),
      roundRobin: c.bracketType === 'ROUND_ROBIN',
      gold: gold === undefined ? null : medalist(gold),
      silver: silver === undefined ? null : medalist(silver),
      bronze: bronze.map(medalist),
    });
    if (gold !== undefined) count(gold, 'GOLD');
    if (silver !== undefined) count(silver, 'SILVER');
    bronze.forEach((id) => count(id, 'BRONZE'));
  }

  return {
    categoryCount: categories.length,
    podiums,
    tally: [...tally.values()].sort(
      (a, b) =>
        b.gold - a.gold ||
        b.silver - a.silver ||
        b.bronze - a.bronze ||
        a.name.localeCompare(b.name, 'vi'),
    ),
    unsupported,
    walkovers,
  };
}

// Vòng tròn có điểm BTC: xếp lại người có điểm theo điểm giảm dần (bằng điểm thì giữ thứ tự theo kết quả thi đấu),
// ba người đầu nhận vàng, bạc, đồng. Loại trực tiếp, hoặc chưa đấu xong (chưa có huy chương), thì giữ nguyên.
export function rankByBtcPoints(
  medals: ReadonlyMap<number, Medal>,
  bracketType: BracketType,
  adjustments: readonly IMedalAdjustmentInput[],
): Map<number, Medal> {
  const scored = adjustments.filter((a) => a.btcPoints !== null);
  if (bracketType !== 'ROUND_ROBIN' || !scored.length || !medals.size)
    return new Map(medals);
  const order: Medal[] = ['GOLD', 'SILVER', 'BRONZE'];
  const place = (id: number) => {
    const medal = medals.get(id);
    return medal ? order.indexOf(medal) : order.length;
  };
  const ranked = [...scored].sort(
    (a, b) =>
      (b.btcPoints ?? 0) - (a.btcPoints ?? 0) ||
      place(a.registrationId) - place(b.registrationId) ||
      a.registrationId - b.registrationId,
  );
  return new Map(
    ranked.slice(0, 3).map((a, i) => [a.registrationId, order[i]]),
  );
}

// Bỏ huy chương của người BTC không xét hoặc quyết định không trao; ô đó để trống, người khác không được đôn lên.
export function withoutWithheld(
  medals: ReadonlyMap<number, Medal>,
  adjustments: readonly IMedalAdjustmentInput[],
): Map<number, Medal> {
  const withheld = new Set(
    adjustments
      .filter((a) => !a.eligible || a.decision === 'NONE')
      .map((a) => a.registrationId),
  );
  return new Map([...medals].filter(([id]) => !withheld.has(id)));
}
