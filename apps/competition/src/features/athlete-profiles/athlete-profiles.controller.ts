import { Controller, Get, Param, Query } from '@nestjs/common';
import { Public } from '@org/guards/auth.guard';
import { LIST_DEFAULT_PAGE_SIZE } from '../../common/constants';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { formatRoundLabel } from '../matches/matches.utils';
import type { Match } from '../matches/entities/match.entity';
import type { Registration } from '../registrations/entities/registration.entity';
import { toVnLocal } from '../../common/utils';
import {
  AthleteProfilesService,
  ageOn,
  matchWinner,
} from './athlete-profiles.service';
import { ListPublicAthletesQueryDto } from './dto/list-public-athletes-query.dto';
import type {
  IAthleteProfile,
  ICareerEntry,
} from './types/athlete-profiles.types';

// Số đối thủ gặp nhiều nhất trả trong hồ sơ.
const RIVAL_LIMIT = 3;

// Hồ sơ VĐV cho khán giả (tab Võ sĩ của app). Không trả CCCD, ảnh CCCD, ngày sinh.
@Controller('public/athletes')
export class PublicAthletesController {
  constructor(private readonly profiles: AthleteProfilesService) {}

  // Trả một trang VĐV đã thi giải công khai (có ảnh trước, rồi theo tên), kèm loại hình, hạng mục gần nhất, số HCV.
  @Public()
  @Get()
  async listAthletes(@Query() query: ListPublicAthletesQueryDto) {
    const result = await this.profiles.listProfiles({
      page: query.page ?? 1,
      limit: query.limit ?? LIST_DEFAULT_PAGE_SIZE,
      search: query.search,
      discipline: query.discipline,
    });
    return {
      items: result.items.map(toSummaryResponse),
      total: result.total,
      page: result.page,
      limit: result.limit,
    };
  }

  // Trả mã các loại hình có VĐV thi, dùng làm nút lọc. Đứng trước ':id' để không bị hiểu là id.
  @Public()
  @Get('disciplines')
  listDisciplines(): Promise<string[]> {
    return this.profiles.listDisciplineCodes();
  }

  // Trả hồ sơ một VĐV: thống kê, huy chương, các lần thi kèm trận, 3 đối thủ gặp nhiều nhất; không có thì 404.
  @Public()
  @Get(':id')
  async getAthlete(@Param('id', ParseDbIdPipe) id: number) {
    const profile = await this.profiles.getProfile(id);
    const withVideo = await this.profiles.careersWithVideo(id, profile.career);
    return toProfileResponse(profile, withVideo);
  }
}

// Dòng danh sách VĐV.
function toSummaryResponse({ athlete, career }: IAthleteProfile) {
  return {
    id: athlete.id,
    full_name: athlete.fullName,
    club_name: athlete.club.name,
    avatar_url: athlete.avatar,
    division: career[0]?.registration.category.name ?? null,
    disciplines: [
      ...new Set(career.map((c) => c.registration.category.discipline.code)),
    ],
    gold_medals: career.filter((c) => c.medal === 'GOLD').length,
    has_profile: career.some((c) =>
      c.matches.some((m) => m.status === 'FINISHED'),
    ),
  };
}

// Hồ sơ đầy đủ của một VĐV.
function toProfileResponse(
  { athlete, career }: IAthleteProfile,
  withVideo: Set<number>,
) {
  const finished = career.flatMap((c) =>
    c.matches
      .filter((m) => m.status === 'FINISHED')
      .map((m) => ({ match: m, fightingId: c.fightingId })),
  );
  const wins = finished.filter(
    ({ match, fightingId }) => matchWinner(match) === fightingId,
  );
  const years = career.map((c) =>
    Number(toVnLocal(c.registration.event.startTime).slice(0, 4)),
  );
  const today = toVnLocal(new Date()).slice(0, 10);
  return {
    id: athlete.id,
    full_name: athlete.fullName,
    club_name: athlete.club.name,
    avatar_url: athlete.avatar,
    age: ageOn(athlete.dob, today),
    first_year: Math.min(...years),
    last_year: Math.max(...years),
    stats: {
      matches: finished.length,
      wins: wins.length,
      losses: finished.length - wins.length,
      submission_wins: wins.filter(
        ({ match }) => match.resultType === 'SUBMISSION',
      ).length,
    },
    medals: {
      gold: career.filter((c) => c.medal === 'GOLD').length,
      silver: career.filter((c) => c.medal === 'SILVER').length,
      bronze: career.filter((c) => c.medal === 'BRONZE').length,
    },
    career: career.map((entry) =>
      toCareerResponse(entry, withVideo.has(entry.registration.id)),
    ),
    rivals: topRivals(career),
  };
}

// Một lần thi: giải, hạng mục, huy chương, thắng–thua và các trận.
function toCareerResponse(entry: ICareerEntry, hasVideo: boolean) {
  const { registration, fightingId } = entry;
  const isKnockout = registration.category.bracketType === 'SINGLE_ELIMINATION';
  const matches = entry.matches.filter((m) => m.status !== 'BYE');
  const won = (m: Match) => matchWinner(m) === fightingId;
  const done = matches.filter((m) => m.status === 'FINISHED');
  return {
    event_id: registration.eventId,
    event_name: registration.event.name,
    event_date: toVnLocal(registration.event.startTime).slice(0, 10),
    category_name: registration.category.name,
    discipline_code: registration.category.discipline.code,
    medal: entry.medal,
    wins: done.filter(won).length,
    losses: done.filter((m) => !won(m)).length,
    is_live: registration.event.status === 'LIVE',
    has_video: hasVideo,
    matches: matches.map((m) => {
      const opponent = opponentOf(m, fightingId);
      return {
        id: m.id,
        round: formatRoundLabel(isKnockout, entry.totalRounds, m.roundNumber),
        opponent_name: opponent?.athlete.fullName ?? null,
        opponent_club: opponent?.athlete.club.name ?? null,
        status: m.status,
        won: m.status === 'FINISHED' ? won(m) : null,
        result_type: m.resultType,
      };
    }),
  };
}

// Hồ sơ đối thủ trong trận (đã nạp kèm VĐV, CLB); null khi chưa có đối thủ.
function opponentOf(match: Match, fightingId: number): Registration | null {
  return match.redRegistrationId === fightingId
    ? match.blueRegistration
    : match.redRegistration;
}

// Đối thủ đã gặp nhiều nhất (trận đã xong), nhiều trận trước; kèm số trận thắng đối thủ đó.
function topRivals(career: readonly ICareerEntry[]) {
  const rivals = new Map<
    number,
    {
      athleteId: number;
      name: string;
      club: string;
      matches: number;
      wins: number;
    }
  >();
  for (const entry of career) {
    for (const match of entry.matches) {
      const opponent = opponentOf(match, entry.fightingId);
      if (match.status !== 'FINISHED' || !opponent) continue;
      const rival = rivals.get(opponent.athleteId) ?? {
        athleteId: opponent.athleteId,
        name: opponent.athlete.fullName,
        club: opponent.athlete.club.name,
        matches: 0,
        wins: 0,
      };
      rival.matches++;
      if (matchWinner(match) === entry.fightingId) rival.wins++;
      rivals.set(opponent.athleteId, rival);
    }
  }
  return [...rivals.values()]
    .sort((a, b) => b.matches - a.matches || b.wins - a.wins)
    .slice(0, RIVAL_LIMIT)
    .map((r) => ({
      athlete_id: r.athleteId,
      full_name: r.name,
      club_name: r.club,
      matches: r.matches,
      wins: r.wins,
    }));
}
