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
    if (!p) return { name: `Hồ sơ #${id}`, unit: '', unitId: 0, year: '' };
    return {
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
    const medals = categoryMedals(c.matches, c.bracketType);
    const idsOf = (medal: Medal) =>
      [...medals].filter(([, m]) => m === medal).map(([id]) => id);
    const [gold] = idsOf('GOLD');
    const [silver] = idsOf('SILVER');
    if (gold === undefined || silver === undefined) continue;
    const bronze = idsOf('BRONZE');
    podiums.push({
      categoryId: c.id,
      name: c.name,
      disciplineId: c.disciplineId,
      disciplineName: c.disciplineName,
      gender: c.gender,
      ageGroup: formatAgeGroup(c.ageMin, c.ageMax),
      roundRobin: c.bracketType === 'ROUND_ROBIN',
      gold: medalist(gold),
      silver: medalist(silver),
      bronze: bronze.map(medalist),
    });
    count(gold, 'GOLD');
    count(silver, 'SILVER');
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
