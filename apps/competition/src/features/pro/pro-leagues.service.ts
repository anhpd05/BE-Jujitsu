import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import type { SaveProLeagueDto } from './dto/save-pro-league.dto';
import { ProEvent } from './entities/pro-event.entity';
import { ProLeague } from './entities/pro-league.entity';
import type { IProLeagueWithEvents } from './types/pro.types';

// Hệ thống giải (league) của CMS. Xóa là xóa mềm; còn event PRO thì không xóa được.
@Injectable()
export class ProLeaguesService {
  constructor(
    @InjectRepository(ProLeague)
    private readonly leagues: Repository<ProLeague>,
    @InjectRepository(ProEvent) private readonly events: Repository<ProEvent>,
  ) {}

  // Trả mọi league (cũ trước, như thứ tự tạo) kèm số event PRO đang có của từng league.
  async listLeagues(): Promise<IProLeagueWithEvents[]> {
    const leagues = await this.leagues.find({ order: { id: 'ASC' } });
    const counts = await this.events
      .createQueryBuilder('event')
      .select('event.leagueId', 'leagueId')
      .addSelect('COUNT(*)', 'count')
      .groupBy('event.leagueId')
      .getRawMany<{ leagueId: number; count: string }>();
    const byLeague = new Map(counts.map((c) => [c.leagueId, Number(c.count)]));
    return leagues.map((league) => ({
      league,
      liveEvents: byLeague.get(league.id) ?? 0,
    }));
  }

  // Thêm league, trả id.
  async createLeague(input: SaveProLeagueDto): Promise<number> {
    const league = await this.leagues.save(
      this.leagues.create(toLeagueColumns(input)),
    );
    return league.id;
  }

  // Sửa đủ trường của league; không có thì 404 PRO_LEAGUE_NOT_FOUND.
  async updateLeague(id: number, input: SaveProLeagueDto): Promise<void> {
    const result = await this.leagues.update(
      { id, deletedAt: IsNull() },
      toLeagueColumns(input),
    );
    if (!result.affected) throw new NotFoundException('PRO_LEAGUE_NOT_FOUND');
  }

  // Xóa mềm league; không có thì 404, còn event PRO thì 409 LEAGUE_IN_USE.
  async deleteLeague(id: number): Promise<void> {
    if (!(await this.leagues.existsBy({ id }))) {
      throw new NotFoundException('PRO_LEAGUE_NOT_FOUND');
    }
    if (await this.events.existsBy({ leagueId: id })) {
      throw new ConflictException('LEAGUE_IN_USE');
    }
    await this.leagues.softDelete({ id });
  }
}

// Đổi body (snake_case) sang cột entity.
function toLeagueColumns(input: SaveProLeagueDto) {
  return {
    name: input.name,
    kind: input.kind,
    season: input.season,
    isActive: input.is_active,
  };
}
