import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import type { Model } from 'mongoose';
import { In, Repository } from 'typeorm';
import type { IPage } from '../../common/types';
import { escapeLike, stripDiacritics } from '../../common/utils';
import { Athlete } from '../athletes/entities/athlete.entity';
import type { BracketType } from '../categories/entities/category.entity';
import { Match } from '../matches/entities/match.entity';
import { Registration } from '../registrations/entities/registration.entity';
import { Video } from '../videos/schemas/video.schema';
import type {
  IAthleteProfile,
  ICareerEntry,
  IMedalMatch,
  IPublicAthleteFilter,
  Medal,
} from './types/athlete-profiles.types';

// Họ tên và tên đoàn đã bỏ dấu, để "duc anh" tìm được "Đức Anh". Phải khớp quy tắc của stripDiacritics.
const SEARCH_TEXT_SQL = `translate(regexp_replace(normalize(athlete.fullName || ' ' || club.name, NFD), '[\\u0300-\\u036f]', '', 'g'), 'đĐ', 'dD')`;

// Hồ sơ VĐV cho khán giả (tab Võ sĩ của app). Chỉ VĐV có hồ sơ CONFIRMED ở giải công khai; không bao giờ đọc ra CCCD,
// ảnh CCCD, ngày sinh (controller chỉ trả tuổi).
@Injectable()
export class AthleteProfilesService {
  constructor(
    @InjectRepository(Athlete) private readonly athletes: Repository<Athlete>,
    @InjectRepository(Registration)
    private readonly registrations: Repository<Registration>,
    @InjectRepository(Match) private readonly matches: Repository<Match>,
    @InjectModel(Video.name) private readonly videos: Model<Video>,
  ) {}

  // Trả một trang VĐV (có ảnh trước, rồi theo tên) kèm các lần thi; search tìm không dấu trong họ tên và tên đoàn,
  // discipline lọc theo mã loại hình.
  async listProfiles(
    filter: IPublicAthleteFilter,
  ): Promise<IPage<IAthleteProfile>> {
    const query = this.athletes
      .createQueryBuilder('athlete')
      .innerJoinAndSelect('athlete.club', 'club')
      .where('athlete.isActive = true')
      .andWhere(
        `EXISTS (SELECT 1 FROM registrations r
          JOIN events e ON e.id = r.event_id AND e.deleted_at IS NULL
          JOIN categories c ON c.id = r.category_id AND c.deleted_at IS NULL
          JOIN disciplines d ON d.id = c.discipline_id
          WHERE r.athlete_id = athlete.id AND r.deleted_at IS NULL AND r.status = 'CONFIRMED' AND e.is_public = true
          AND (CAST(:discipline AS varchar) IS NULL OR d.code = :discipline))`,
        { discipline: filter.discipline ?? null },
      );
    if (filter.search) {
      query.andWhere(`${SEARCH_TEXT_SQL} ILIKE :search`, {
        search: `%${escapeLike(stripDiacritics(filter.search.trim()))}%`,
      });
    }
    const [athletes, total] = await query
      // id ở cuối để thứ tự luôn cố định: thiếu nó thì VĐV trùng tên có thể lặp hoặc sót giữa hai trang.
      .addSelect(
        "CASE WHEN COALESCE(athlete.avatar, '') = '' THEN 1 ELSE 0 END",
        'no_photo',
      )
      .orderBy('no_photo', 'ASC')
      .addOrderBy('athlete.fullName', 'ASC')
      .addOrderBy('athlete.id', 'ASC')
      .skip((filter.page - 1) * filter.limit)
      .take(filter.limit)
      .getManyAndCount();
    const careers = await this.loadCareers(athletes.map((a) => a.id));
    return {
      items: athletes.map((athlete) => ({
        athlete,
        career: careers.get(athlete.id) ?? [],
      })),
      total,
      page: filter.page,
      limit: filter.limit,
    };
  }

  // Mã các loại hình mà VĐV trong danh sách đã thi, theo bảng chữ cái: app dùng làm nút lọc.
  async listDisciplineCodes(): Promise<string[]> {
    const rows = await this.registrations
      .createQueryBuilder('registration')
      .innerJoin('registration.athlete', 'athlete')
      .innerJoin('registration.event', 'event')
      .innerJoin('registration.category', 'category')
      .innerJoin('category.discipline', 'discipline')
      .select('DISTINCT discipline.code', 'code')
      .where("registration.status = 'CONFIRMED'")
      .andWhere('athlete.isActive = true')
      .andWhere('event.isPublic = true')
      .orderBy('code', 'ASC')
      .getRawMany<{ code: string }>();
    return rows.map((row) => row.code);
  }

  // Trả hồ sơ một VĐV; không có, ngừng hoạt động hoặc chưa thi giải công khai nào thì 404 ATHLETE_NOT_FOUND.
  async getProfile(id: number): Promise<IAthleteProfile> {
    const athlete = await this.athletes.findOne({
      where: { id, isActive: true },
      relations: { club: true },
    });
    const career = (await this.loadCareers([id])).get(id) ?? [];
    if (!athlete || career.length === 0) {
      throw new NotFoundException('ATHLETE_NOT_FOUND');
    }
    return { athlete, career };
  }

  // Lần thi nào có video: video gắn VĐV trong giải đó, hoặc gắn một trận của lần thi. Trả tập id hồ sơ đăng ký.
  async careersWithVideo(
    athleteId: number,
    career: readonly ICareerEntry[],
  ): Promise<Set<number>> {
    const videos = await this.videos
      .find({
        deletedAt: null,
        isActive: true,
        $or: [
          { athleteId },
          {
            matchId: {
              $in: career.flatMap((c) => c.matches.map((m) => String(m.id))),
            },
          },
        ],
      })
      .select({ athleteId: 1, eventId: 1, matchId: 1 })
      .lean<Pick<Video, 'athleteId' | 'eventId' | 'matchId'>[]>();
    const withVideo = new Set<number>();
    for (const entry of career) {
      const matchIds = new Set(entry.matches.map((m) => String(m.id)));
      const has = videos.some(
        (v) =>
          (v.athleteId === athleteId &&
            v.eventId === entry.registration.eventId) ||
          (v.matchId !== null && matchIds.has(v.matchId)),
      );
      if (has) withVideo.add(entry.registration.id);
    }
    return withVideo;
  }

  // Các lần thi (hồ sơ CONFIRMED ở giải công khai) của từng VĐV, mới nhất trước, kèm trận và huy chương.
  private async loadCareers(
    athleteIds: readonly number[],
  ): Promise<Map<number, ICareerEntry[]>> {
    const result = new Map<number, ICareerEntry[]>();
    if (athleteIds.length === 0) return result;
    const registrations = (
      await this.registrations.find({
        where: { athleteId: In(athleteIds), status: 'CONFIRMED' },
        relations: { event: true, category: { discipline: true } },
      })
    ).filter((r) => r.event.isPublic);
    // Sơ đồ nháp (chưa công bố) không lộ ra ngoài: lần thi vẫn hiện nhưng chưa có trận, huy chương.
    const categoryIds = [
      ...new Set(
        registrations
          .filter((r) => r.category.bracketState === 'PUBLISHED')
          .map((r) => r.categoryId),
      ),
    ];
    const matches = categoryIds.length
      ? await this.matches.find({
          where: { categoryId: In(categoryIds) },
          relations: {
            redRegistration: { athlete: { club: true } },
            blueRegistration: { athlete: { club: true } },
          },
        })
      : [];
    const byCategory = groupBy(matches, (m) => m.categoryId);
    for (const registration of registrations) {
      const fightingId = registration.parentId ?? registration.id;
      const categoryMatches = byCategory.get(registration.categoryId) ?? [];
      const entry: ICareerEntry = {
        registration,
        fightingId,
        medal:
          categoryMedals(
            categoryMatches,
            registration.category.bracketType,
          ).get(fightingId) ?? null,
        totalRounds: Math.max(0, ...categoryMatches.map((m) => m.roundNumber)),
        matches: categoryMatches
          .filter(
            (m) =>
              m.redRegistrationId === fightingId ||
              m.blueRegistrationId === fightingId,
          )
          .sort((a, b) => a.roundNumber - b.roundNumber || a.id - b.id),
      };
      const list = result.get(registration.athleteId) ?? [];
      list.push(entry);
      result.set(registration.athleteId, list);
    }
    for (const list of result.values()) {
      list.sort(
        (a, b) =>
          b.registration.event.startTime.getTime() -
          a.registration.event.startTime.getTime(),
      );
    }
    return result;
  }
}

// Gom phần tử theo khóa.
function groupBy<T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const list = map.get(key(item)) ?? [];
    list.push(item);
    map.set(key(item), list);
  }
  return map;
}

// Id hồ sơ thắng / thua của trận đã có kết quả; null khi trận chưa xong (hoặc BYE).
export function matchWinner(match: IMedalMatch): number | null {
  if (match.status !== 'FINISHED' || !match.winCorner) return null;
  return match.winCorner === 'RED'
    ? match.redRegistrationId
    : match.blueRegistrationId;
}

export function matchLoser(match: IMedalMatch): number | null {
  if (match.status !== 'FINISHED' || !match.winCorner) return null;
  return match.winCorner === 'RED'
    ? match.blueRegistrationId
    : match.redRegistrationId;
}

// Huy chương của một hạng mục theo id hồ sơ ra sàn. Loại trực tiếp: vàng thắng chung kết, bạc thua chung kết, đồng thua
// bán kết (2 HCĐ); chung kết chưa xong thì chưa ai có vàng/bạc. Vòng tròn: chỉ trao khi mọi trận đã xong, xếp theo số
// trận thắng rồi số trận thua.
export function categoryMedals(
  matches: readonly IMedalMatch[],
  bracketType: BracketType,
): Map<number, Medal> {
  const medals = new Map<number, Medal>();
  if (matches.length === 0) return medals;
  const give = (id: number | null, medal: Medal) => {
    if (id !== null) medals.set(id, medal);
  };
  if (bracketType === 'SINGLE_ELIMINATION') {
    const finalRound = Math.max(...matches.map((m) => m.roundNumber));
    for (const match of matches) {
      if (match.roundNumber === finalRound) {
        give(matchWinner(match), 'GOLD');
        give(matchLoser(match), 'SILVER');
      } else if (match.roundNumber === finalRound - 1) {
        give(matchLoser(match), 'BRONZE');
      }
    }
    return medals;
  }
  const played = matches.filter((m) => m.status !== 'BYE');
  if (played.some((m) => m.status !== 'FINISHED')) return medals;
  const tally = new Map<number, { win: number; loss: number }>();
  const add = (id: number | null, key: 'win' | 'loss') => {
    if (id === null) return;
    const row = tally.get(id) ?? { win: 0, loss: 0 };
    row[key]++;
    tally.set(id, row);
  };
  for (const match of played) {
    add(matchWinner(match), 'win');
    add(matchLoser(match), 'loss');
  }
  // shortcut: hòa số trận thắng và thua thì giữ thứ tự hồ sơ, chưa xét đối đầu; cần thì thêm luật phụ của BTC.
  const ranked = [...tally.entries()].sort(
    ([idA, a], [idB, b]) => b.win - a.win || a.loss - b.loss || idA - idB,
  );
  const order: Medal[] = ['GOLD', 'SILVER', 'BRONZE'];
  ranked.slice(0, 3).forEach(([id], i) => medals.set(id, order[i]));
  return medals;
}

// Tuổi tròn tại ngày `today` ("YYYY-MM-DD") từ ngày sinh "YYYY-MM-DD"; null khi chưa có ngày sinh.
export function ageOn(dob: string | null, today: string): number | null {
  if (!dob) return null;
  const years = Number(today.slice(0, 4)) - Number(dob.slice(0, 4));
  return today.slice(5) < dob.slice(5) ? years - 1 : years;
}
