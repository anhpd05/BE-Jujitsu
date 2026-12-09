import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { MatchScore } from './schemas/match-score.schema';
import type {
  IJudgeSheet,
  IMatchResult,
  IMatchSnapshot,
} from './types/matches.types';

// Lưu phiếu đã duyệt từng hiệp và kết quả trận vào Mongo, theo mã lần mở trận (openId) do laptop sân sinh.
// Luật chung: lệnh mang openId khác mã hiện hành của trận là lệnh cũ, bị từ chối bằng 409.
@Injectable()
export class MatchesService {
  constructor(
    @InjectModel(MatchScore.name) private readonly scores: Model<MatchScore>,
  ) {}

  // Ghi hồ sơ lần mở trận. Cùng openId: giữ nguyên (gửi lại). Khác hoặc chưa có: xóa phiếu cũ, lưu mã mới.
  // Lọc theo _id và result: null, so mã trong pipeline: lọc thêm openId kèm upsert sẽ va khóa _id (lỗi E11000).
  // Hồ sơ đã có kết quả thì không khớp filter → upsert va khóa _id → E11000 → 409: không bao giờ xóa kết quả đã chốt
  // (ví dụ E1 đã gửi nhưng competition chưa xử lý xong, trận vẫn FIGHTING, sân lại mở bằng mã mới).
  async writeOpening(
    matchId: number,
    openId: string,
    match: IMatchSnapshot,
  ): Promise<void> {
    // Pipeline update không cast, không validate theo schema, nên mọi giá trị từ sân bọc bằng $literal
    // (chuỗi bắt đầu bằng "$" sẽ bị hiểu là đường dẫn trường). DTO phải kiểm dữ liệu trước khi tới đây.
    const same = { $eq: ['$openId', openId] };
    try {
      await this.scores.updateOne(
        { _id: matchId, result: null },
        [
          {
            $set: {
              rounds: { $cond: [same, '$rounds', { $literal: {} }] },
              updatedAt: { $cond: [same, '$updatedAt', '$$NOW'] },
              createdAt: { $ifNull: ['$createdAt', '$$NOW'] },
              openId: { $literal: openId },
              eventId: { $literal: match.eventId },
              bout: { $literal: match.bout },
              match: { $literal: match },
              result: null,
            },
          },
        ],
        // timestamps: false vì pipeline tự đặt createdAt/updatedAt (cùng openId thì không đổi gì).
        { upsert: true, updatePipeline: true, timestamps: false },
      );
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw new ConflictException('MATCH_ALREADY_FINISHED');
      }
      throw error;
    }
  }

  // Hủy lần mở: chỉ khi đúng openId hiện hành và chưa có kết quả thì xóa phiếu và mã. Không khớp (đã hủy, mã mới hơn,
  // đã có kết quả, chưa có hồ sơ) thì thôi, không lỗi: gửi lại lệnh hủy vô hại.
  async writeAbort(matchId: number, openId: string): Promise<void> {
    await this.scores.updateOne(
      { _id: matchId, openId, result: null },
      { $set: { openId: null, rounds: {}, result: null } },
    );
  }

  // Lưu phiếu thô của một hiệp; gửi lại cùng hiệp thì ghi đè. Chỉ lưu khi openId đúng mã hiện hành.
  // Không khớp: chưa có hồ sơ → 404 MATCH_NOT_OPENED; có hồ sơ (mã khác hoặc đã hủy) → 409 STALE_OPEN_ID.
  async writeRound(
    matchId: number,
    openId: string,
    round: number,
    judges: IJudgeSheet[],
  ): Promise<void> {
    // round đã được DTO kiểm là số nguyên 1..MAX_ROUND trước khi ghép vào đường dẫn 'rounds.<round>'.
    const result = await this.scores.updateOne(
      { _id: matchId, openId },
      { $set: { [`rounds.${round}`]: judges } },
      // Mặc định Mongoose không kiểm required khi update; runValidators để phiếu thiếu góc bị chặn.
      { runValidators: true },
    );
    // Quyết định theo matchedCount (modifiedCount có thể 0 khi ghi đè y hệt).
    if (result.matchedCount === 1) return;
    const exists = await this.scores.exists({ _id: matchId });
    if (!exists) throw new NotFoundException('MATCH_NOT_OPENED');
    throw new ConflictException('STALE_OPEN_ID');
  }

  // Lưu kết quả trận. Kết quả đầu tiên của một lần mở là bất biến: gửi lại y hệt thì coi là gửi lại, gửi khác thì 409
  // (competition chỉ bỏ qua tin E1 trùng đúng 5 trường, khác một trường là ghi đè người thắng).
  // Chưa có hồ sơ thì tạo mới kèm thông tin trận (luật "sân luôn thắng"). Mã khác → 409 STALE_OPEN_ID.
  async writeResult(
    matchId: number,
    openId: string,
    result: IMatchResult,
    match: IMatchSnapshot,
  ): Promise<void> {
    try {
      await this.scores.updateOne(
        { _id: matchId, openId, result: null },
        {
          $set: { result },
          $setOnInsert: { eventId: match.eventId, bout: match.bout, match },
        },
        { upsert: true, runValidators: true },
      );
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      // Đã có hồ sơ nhưng không khớp filter (mã khác, hoặc đã có kết quả): đọc lại để biết là trường hợp nào.
      const doc = await this.scores
        .findById(matchId)
        .select({ openId: 1, result: 1 })
        .lean<{ openId: string | null; result: IMatchResult | null }>();
      if (doc?.openId !== openId) throw new ConflictException('STALE_OPEN_ID');
      if (sameResult(doc.result, result)) return; // gửi lại y hệt
      throw new ConflictException('RESULT_ALREADY_RECORDED');
    }
  }
}

// Hai kết quả giống nhau khi đủ 5 trường giống nhau (cùng tiêu chí duplicate của competition).
export const sameResult = (
  a: IMatchResult | null,
  b: IMatchResult,
): boolean =>
  a !== null &&
  a.winCorner === b.winCorner &&
  a.resultType === b.resultType &&
  a.finishRound === b.finishRound &&
  a.finishTime === b.finishTime &&
  a.description === b.description;

// Lỗi E11000 của Mongo (trùng khóa).
export const isDuplicateKey = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === 11000;
