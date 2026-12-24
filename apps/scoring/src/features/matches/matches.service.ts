import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type {
  IDayPackage,
  IMatchOpeningReply,
} from '@org/messaging/scoring-competition.contract';
import type { Model } from 'mongoose';
import { PG_INT_MAX } from '../../common/constants';
import { CompetitionClient } from './competition.client';
import type { AbortMatchDto } from './dto/abort-match.dto';
import type { FinishMatchDto } from './dto/finish-match.dto';
import type { OpenMatchDto } from './dto/open-match.dto';
import type { SaveRoundDto } from './dto/save-round.dto';
import {
  MatchScore,
  type MatchScoreRecord,
} from './schemas/match-score.schema';
import type {
  ICornerSheet,
  IJudgeScore,
  IDayScores,
  IJudgeSheet,
  IMatchResult,
  IMatchSnapshot,
  IPublicScore,
  IScoreLine,
  IScoreLookup,
  IScoreRound,
} from './types/matches.types';

// Lưu phiếu đã duyệt từng hiệp và kết quả trận vào Mongo, theo mã lần mở trận (openId) do laptop sân sinh.
// Luật chung: lệnh mang openId khác mã hiện hành của trận là lệnh cũ, bị từ chối bằng 409.
@Injectable()
export class MatchesService {
  private readonly logger = new Logger(MatchesService.name);
  private readonly listeners = new Set<(matchId: number) => void>();

  constructor(
    @InjectModel(MatchScore.name) private readonly scores: Model<MatchScore>,
    private readonly competition: CompetitionClient,
  ) {}

  // Kênh khán giả đăng ký để đẩy điểm mỗi khi hồ sơ một trận vừa ghi xong; trả hàm hủy đăng ký.
  // Listener chạy ngay trong lệnh của bàn trọng tài nên không được ném lỗi và không được làm lệnh phải chờ.
  onChange(listener: (matchId: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // Điểm của một trận cho khán giả. Chỉ đọc hồ sơ, không kiểm quyền xem: nơi gọi phải hỏi MatchVisibilityService trước.
  async getPublicScore(matchId: number): Promise<IPublicScore> {
    const doc = await this.scores.findById(matchId).lean<MatchScoreRecord>();
    return toPublicScore(matchId, doc);
  }

  // Gói ngày thi đấu cho laptop sân: hỏi competition (S1), trả nguyên gói.
  getDayPackage(eventId: number, day: number): Promise<IDayPackage> {
    return this.competition.dayPackage({ eventId, day });
  }

  // Tra phiếu cho CMS theo (giải, số trận). Số trận là chuỗi người dùng gõ: chỉ nhận toàn chữ số và trong giới hạn
  // int của Postgres, sai dạng trả notfound (200) để FE hiện câu báo thay vì modal trống.
  // Số trận có thể trùng (competition đánh số lại khi công bố lại lịch): lấy hồ sơ mới cập nhật nhất.
  async lookupScores(eventId: number, boutText: string): Promise<IScoreLookup> {
    if (!/^\d+$/.test(boutText) || Number(boutText) > PG_INT_MAX)
      return { state: 'notfound' };
    const doc = await this.scores
      .findOne({ eventId, bout: Number(boutText) })
      .sort({ updatedAt: -1 })
      .lean<MatchScoreRecord>();
    return toScoreLookup(doc);
  }

  // Lịch sử điểm của một ngày cho file xuất của CMS: trận lấy từ gói ngày của competition (lịch chưa công bố thì lỗi
  // của competition trả nguyên), phiếu đọc một lần từ Mongo theo id trận.
  async getDayScores(eventId: number, day: number): Promise<IDayScores> {
    const pkg = await this.competition.dayPackage({ eventId, day });
    const matches = pkg.slots.flatMap((slot) =>
      slot.matches.map((match) => ({ slot: slot.name, match })),
    );
    const docs = matches.length
      ? await this.scores
          .find({ _id: { $in: matches.map(({ match }) => match.id) } })
          .lean<MatchScoreRecord[]>()
      : [];
    const byId = new Map(docs.map((doc) => [Number(doc._id), doc]));
    return {
      eventName: pkg.event_name,
      day: pkg.day,
      date: pkg.date,
      matches: matches.map(({ slot, match }) => {
        const doc = byId.get(match.id);
        return {
          slot,
          bout: match.bout,
          category: match.category_name,
          round: match.round_label,
          red: match.red.name,
          blue: match.blue.name,
          result: doc?.result ?? null,
          rounds: doc ? toScoreRounds(doc) : [],
        };
      }),
    };
  }

  // Mở trận (saga 2 bước): S1 trước, Mongo sau. Mongo lỗi hạ tầng → hoàn tác S1 theo thứ tự ngược (abort cùng
  // openId) rồi trả 5xx để sân gửi lại. Mongo 409 (trận đã xong) thì không hoàn tác: competition đang đúng.
  async open(matchId: number, dto: OpenMatchDto): Promise<IMatchOpeningReply> {
    const reply = await this.competition.start({ matchId, openId: dto.openId });
    const decision = decideOpening(reply, dto.openId);
    if (decision === 'finished')
      throw new ConflictException('MATCH_ALREADY_FINISHED');
    if (decision === 'stale') throw new ConflictException('STALE_OPEN_ID');
    try {
      // nếu decision === 'write' thì ghi hồ sơ, nếu gửi lại y hệt thì coi là gửi lại và ghi đè phiếu cũ.
      await this.writeOpening(matchId, dto.openId, dto.match);
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      // Abort lỗi (competition cũng sập) chỉ ghi log: sân gửi lại lệnh mở, S1 + Mongo chạy lại từ đầu và tự khớp.
      await this.competition
        .abort({ matchId, openId: dto.openId })
        .catch((abortError: unknown) =>
          this.logger.warn(
            `Hoàn tác S1 trận ${matchId} (${dto.openId}) lỗi: ${String(abortError)}`,
          ),
        );
      throw error;
    }
    this.notify(matchId);
    return reply;
  }

  // Hủy mở trận: S1 trước; hồ sơ chỉ bị xóa phiếu khi đúng mã và chưa có kết quả.
  // Trận đã xong (vd. BTC nhập kết quả tay trên CMS khi đang đấu, competition giữ nguyên openId) thì competition không
  // hủy, nên scoring cũng không được xóa phiếu: trả 409 như `open`.
  // Trận vẫn đang đấu theo mã khác (venue khác đang giữ trận, hoặc lần mở này chưa lên cloud) thì lệnh hủy không có tác
  // dụng: 409 STALE_OPEN_ID để sân biết, không trả 200 như đã hủy. Trận đã về chờ đấu (đã hủy rồi) vẫn 200: gửi lại vô hại.
  async abort(
    matchId: number,
    dto: AbortMatchDto,
  ): Promise<IMatchOpeningReply> {
    const reply = await this.competition.abort({
      matchId,
      openId: dto.openId,
    });
    if (reply.status === 'FINISHED')
      throw new ConflictException('MATCH_ALREADY_FINISHED');
    if (reply.status === 'FIGHTING' && reply.openId !== dto.openId)
      throw new ConflictException('STALE_OPEN_ID');
    await this.writeAbort(matchId, dto.openId);
    this.notify(matchId);
    return reply;
  }

  // Lưu phiếu một hiệp (chỉ Mongo, không gọi competition).
  async saveRound(
    matchId: number,
    round: number,
    dto: SaveRoundDto,
  ): Promise<void> {
    await this.writeRound(matchId, dto.openId, round, dto.judges);
    this.notify(matchId);
  }

  // Chốt trận: Mongo trước, E1 sau. E1 lỗi → 503, sân gửi lại đúng lệnh này.
  // Báo khán giả trước E1: kết quả đã nằm ở Mongo, RabbitMQ chậm hay lỗi không làm app thiếu kết quả.
  async finish(matchId: number, dto: FinishMatchDto): Promise<void> {
    const result: IMatchResult = {
      winCorner: dto.winCorner,
      resultType: dto.resultType,
      finishRound: dto.finishRound,
      finishTime: dto.finishTime,
      description: dto.description,
    };
    await this.writeResult(matchId, dto.openId, result, dto.match); // mongo
    this.notify(matchId);

    // E1 lỗi → 503, sân gửi lại đúng lệnh này. E1 xác nhận → 200.
    await this.competition.matchFinished({
      matchId,
      openId: dto.openId,
      ...result,
    });
  }

  // Báo hồ sơ của trận vừa đổi.
  private notify(matchId: number): void {
    this.listeners.forEach((listener) => listener(matchId));
  }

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
        { _id: matchId, openId, result: null }, // Chi ghi trận chưa có kq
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
export const sameResult = (a: IMatchResult | null, b: IMatchResult): boolean =>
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

// S1 match.start đã trả lời: ghi hồ sơ khi trận đang đấu đúng lần mở này; trận đã xong thì 'finished'; còn lại 'stale'.
export function decideOpening(
  reply: IMatchOpeningReply,
  openId: string,
): 'write' | 'finished' | 'stale' {
  if (reply.status === 'FINISHED') return 'finished';
  return reply.status === 'FIGHTING' && reply.openId === openId
    ? 'write'
    : 'stale';
}

// Dựng kết quả tra phiếu cho FE từ hồ sơ Mongo (đọc bằng lean). Mỗi góc rút gọn thành tech/win/pen/fin.
// notfound: chưa có hồ sơ hoặc hồ sơ không có thông tin trận. nopoints: chưa phiếu nào được nộp (vừa mở, đã hủy).
// source 'archive' khi trận đã có kết quả, ngược lại 'live' (đang đấu).
export function toScoreLookup(doc: MatchScoreRecord | null): IScoreLookup {
  if (!doc?.match) return { state: 'notfound' };
  const match = {
    category: doc.match.category,
    round: doc.match.round,
    red: doc.match.red.name,
    blue: doc.match.blue.name,
  };
  const rounds = toScoreRounds(doc);
  if (!rounds.some((r) => r.judges.some((j) => j.approved)))
    return { state: 'nopoints', match };
  return {
    state: 'ok',
    source: doc.result ? 'archive' : 'live',
    match,
    rounds,
  };
}

// Dựng điểm cho khán giả từ hồ sơ Mongo. Không có tên giám định (chỉ ghế J1, J2…) và mô tả bàn gõ tay.
// waiting: chưa mở lần nào hoặc đã hủy mở; live: đang đấu; finished: đã chốt kết quả ở sân.
// Lúc waiting không trả thông tin trận: hồ sơ còn giữ bản của lần mở đã hủy, BTC có thể đã đổi số trận hoặc VĐV.
export function toPublicScore(
  matchId: number,
  doc: MatchScoreRecord | null,
): IPublicScore {
  const status = doc?.result ? 'finished' : doc?.openId ? 'live' : 'waiting';
  return {
    matchId,
    status,
    match:
      doc?.match && status !== 'waiting'
        ? {
            bout: doc.match.bout,
            category: doc.match.category,
            round: doc.match.round,
            red: { name: doc.match.red.name, club: doc.match.red.club },
            blue: { name: doc.match.blue.name, club: doc.match.blue.club },
          }
        : null,
    rounds: doc ? toScoreRounds(doc) : [],
    result: doc?.result
      ? {
          winCorner: doc.result.winCorner,
          resultType: doc.result.resultType,
          finishRound: doc.result.finishRound,
          finishTime: doc.result.finishTime,
        }
      : null,
    updatedAt: doc?.updatedAt.toISOString() ?? null,
  };
}

// Phiếu các hiệp của hồ sơ, theo thứ tự hiệp.
export const toScoreRounds = (doc: MatchScoreRecord): IScoreRound[] =>
  Object.entries(doc.rounds ?? {})
    .map(([round, sheets]) => ({
      round: Number(round),
      judges: sheets.map(toJudgeScore),
    }))
    .sort((a, b) => a.round - b.round);

const toScoreLine = (c: ICornerSheet): IScoreLine => ({
  tech: c.technical,
  win: c.winning,
  pen: c.minus_point,
  fin: c.finishes,
});
const toJudgeScore = (j: IJudgeSheet): IJudgeScore => ({
  judge: j.seat,
  approved: !j.skipped,
  red: toScoreLine(j.red),
  blue: toScoreLine(j.blue),
});
