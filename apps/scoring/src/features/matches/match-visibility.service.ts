import { Injectable } from '@nestjs/common';
import {
  VISIBILITY_CACHE_MAX,
  VISIBILITY_TTL_MS,
} from '../../common/constants';
import { CompetitionClient } from './competition.client';

interface ICachedAnswer {
  answer: Promise<boolean>;
  expiresAt: number;
}

// Khán giả có được xem điểm của trận không. Luật nằm ở competition (giải đang hiện, lịch đã công bố, trận đã có sàn);
// ở đây chỉ hỏi và nhớ câu trả lời VISIBILITY_TTL_MS, cả câu "không" để dò mã trận bịa không dội sang competition.
@Injectable()
export class MatchVisibilityService {
  private readonly cache = new Map<number, ICachedAnswer>();

  constructor(private readonly competition: CompetitionClient) {}

  // Không hỏi được competition thì ném lỗi 5xx và không nhớ gì: nơi gọi không được coi lỗi là "được xem" hay "bị ẩn".
  // Nhớ cả promise đang chờ, nên nhiều khán giả vào cùng lúc chỉ thành một câu hỏi.
  isPublic(matchId: number): Promise<boolean> {
    const cached = this.cache.get(matchId);
    if (cached && cached.expiresAt > Date.now()) return cached.answer;

    const answer = this.competition
      .matchPublicCheck({ matchId })
      .then((reply) => reply.isPublic);
    const entry = { answer, expiresAt: Date.now() + VISIBILITY_TTL_MS };
    // Xóa trước khi ghi để mục mới luôn nằm cuối Map: mục đầu tiên là mục cũ nhất, đầy thì bỏ nó.
    this.cache.delete(matchId);
    if (this.cache.size >= VISIBILITY_CACHE_MAX)
      this.cache.delete(this.cache.keys().next().value as number);
    this.cache.set(matchId, entry);
    answer.catch(() => {
      if (this.cache.get(matchId) === entry) this.cache.delete(matchId);
    });
    return answer;
  }
}
