import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Athlete } from '../athletes/entities/athlete.entity';
import { Match } from '../matches/entities/match.entity';

// Liên kết từ nội dung ở Mongo (video, thông báo) sang VĐV, trận ở Postgres: hai DB khác nhau nên không có khóa ngoại,
// service phải tự kiểm trước khi lưu.
@Injectable()
export class ContentLinksService {
  constructor(
    @InjectRepository(Athlete) private readonly athletes: Repository<Athlete>,
    @InjectRepository(Match) private readonly matches: Repository<Match>,
  ) {}

  // Kiểm VĐV được gắn có tồn tại, không thì 404 ATHLETE_NOT_FOUND; null hoặc undefined là không gắn nên bỏ qua.
  async assertAthleteExists(
    athleteId: number | null | undefined,
  ): Promise<void> {
    if (
      athleteId != null &&
      !(await this.athletes.existsBy({ id: athleteId }))
    ) {
      throw new NotFoundException('ATHLETE_NOT_FOUND');
    }
  }

  // Trả id giải của trận được gắn. Không có trận thì 404 MATCH_NOT_FOUND; nội dung đã gắn giải khác giải của trận thì 400
  // MATCH_EVENT_MISMATCH.
  async resolveMatchEvent(
    matchId: number,
    eventId: number | null,
  ): Promise<number> {
    const match = await this.matches.findOne({
      where: { id: matchId },
      select: { id: true, eventId: true },
    });
    if (!match) throw new NotFoundException('MATCH_NOT_FOUND');
    if (eventId !== null && match.eventId !== eventId) {
      throw new BadRequestException('MATCH_EVENT_MISMATCH');
    }
    return match.eventId;
  }

  // Nhãn "#12 · Fighting Nam 62kg" của nhiều trận trong một truy vấn (trận chưa đánh số thì chỉ có tên hạng mục). Trận đã
  // bị xóa (vd. bốc thăm lại) không có trong kết quả.
  async findMatchLabels(
    matchIds: readonly (number | null)[],
  ): Promise<Map<number, string>> {
    const ids = [...new Set(matchIds.filter((id) => id !== null))];
    if (ids.length === 0) return new Map();
    const matches = await this.matches.find({
      where: { id: In(ids) },
      relations: { category: true },
    });
    return new Map(
      matches.map((match) => [
        match.id,
        match.boutNumber === null
          ? match.category.name
          : `#${match.boutNumber} · ${match.category.name}`,
      ]),
    );
  }
}
