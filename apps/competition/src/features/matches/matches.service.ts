import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  type FindOptionsRelations,
  type FindOptionsWhere,
  In,
  IsNull,
  Not,
  Repository,
} from 'typeorm';
import type {
  IMatchFinishedEvent,
  IMatchOpeningReply,
  IMatchOpeningRequest,
} from '@org/messaging/scoring-competition.contract';
import { compareCategories } from '../categories/category-order';
import { Event } from '../events/entities/event.entity';
import { type Corner, Match, type MatchStatus } from './entities/match.entity';
import { formatRoundLabel, getRegistrationPerson } from './matches.utils';
import type {
  IFeederInfo,
  IMatchView,
  INextMatchState,
  INotice,
  IOpeningTarget,
  IRecordResultInput,
  IResultTarget,
  IScoringResultTarget,
} from './types/matches.types';

// Quan hệ nạp kèm khi dựng response trận: hạng mục + loại hình (sắp, nhãn), hồ sơ hai góc + VĐV + CLB, sàn đã công bố.
const MATCH_VIEW_RELATIONS: FindOptionsRelations<Match> = {
  category: { discipline: true },
  redRegistration: { athlete: { club: true } },
  blueRegistration: { athlete: { club: true } },
  slot: true,
};

// Trận của sơ đồ: danh sách, chi tiết, ghi kết quả chính thức (người thắng sang trận kế). Ghi chạy trong transaction,
// việc đầu tiên là khóa dòng giải (thứ tự khóa chung của app).
@Injectable()
export class MatchesService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Match) private readonly matches: Repository<Match>,
  ) {}

  // Đọc các trận khớp `where` kèm mọi thứ response cần bằng 2 câu đọc: trận + quan hệ, rồi mọi trận cùng hạng mục để
  // biết số vòng của sơ đồ và trận nguồn của từng góc.
  async findMatchViews(
    where: FindOptionsWhere<Match> | FindOptionsWhere<Match>[],
  ): Promise<IMatchView[]> {
    const rows = await this.matches.find({
      where,
      relations: MATCH_VIEW_RELATIONS,
    });
    if (rows.length === 0) return [];
    const siblings = await this.matches.find({
      where: {
        categoryId: In([...new Set(rows.map((row) => row.categoryId))]),
      },
      select: {
        id: true,
        categoryId: true,
        roundNumber: true,
        nextMatchId: true,
        nextCorner: true,
        status: true,
        boutNumber: true,
      },
    });
    const totalRounds = new Map<number, number>();
    const feeders = new Map<number, IMatchView['feeders']>();
    for (const sibling of siblings) {
      totalRounds.set(
        sibling.categoryId,
        Math.max(totalRounds.get(sibling.categoryId) ?? 0, sibling.roundNumber),
      );
      if (sibling.nextMatchId === null) continue;
      const pair = feeders.get(sibling.nextMatchId) ?? {
        red: null,
        blue: null,
      };
      const feeder: IFeederInfo = {
        status: sibling.status,
        boutNumber: sibling.boutNumber,
      };
      if (sibling.nextCorner === 'RED') pair.red = feeder;
      else pair.blue = feeder;
      feeders.set(sibling.nextMatchId, pair);
    }
    return rows.map((match) => ({
      match,
      totalRounds: totalRounds.get(match.categoryId) ?? match.roundNumber,
      isKnockout: match.category.bracketType === 'SINGLE_ELIMINATION',
      feeders: feeders.get(match.id) ?? { red: null, blue: null },
    }));
  }

  // Trận của giải trừ trận BYE, sắp theo hạng mục, vòng, vị trí; `publishedOnly` chỉ lấy hạng mục đã công bố sơ đồ.
  // Giải không có thì 404.
  async listEventMatches(
    eventId: number,
    publishedOnly: boolean,
  ): Promise<IMatchView[]> {
    const event = await this.matches.manager.findOneBy(Event, { id: eventId });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    const where: FindOptionsWhere<Match> = { eventId, status: Not('BYE') };
    if (publishedOnly) where.category = { bracketState: 'PUBLISHED' };
    const views = await this.findMatchViews(where);
    return views.sort(
      (a, b) =>
        compareCategories(a.match.category, b.match.category) ||
        a.match.roundNumber - b.match.roundNumber ||
        a.match.branchPosition - b.match.branchPosition,
    );
  }

  // Một trận (cả trận BYE); không có thì 404 MATCH_NOT_FOUND.
  async getMatch(id: number): Promise<IMatchView> {
    const [view] = await this.findMatchViews({ id });
    if (!view) throw new NotFoundException('MATCH_NOT_FOUND');
    return view;
  }

  // Ghi (hoặc sửa) kết quả chính thức và đưa người thắng vào góc của trận kế; trả điều BTC cần biết. Lỗi: trận không
  // có 404; trận BYE, thiếu góc, sơ đồ chưa công bố, trận kế đã đấu với người thắng khác thì 409. Giải đã kết thúc vẫn
  // ghi được (BTC sửa sau giải).
  async recordResult(
    id: number,
    input: IRecordResultInput,
    openId?: string,
  ): Promise<INotice[]> {
    const found = await this.matches.findOne({
      where: { id },
      select: { id: true, eventId: true },
    });
    if (!found) throw new NotFoundException('MATCH_NOT_FOUND');
    return this.dataSource.transaction(async (manager) => {
      await manager.findOne(Event, {
        where: { id: found.eventId },
        lock: { mode: 'pessimistic_write' },
      });
      // Đọc lại sau khi khóa giải (trận có thể vừa đổi); không kèm lock vì có relations (khóa giải đã đủ).
      const match = await manager.findOne(Match, {
        where: { id },
        relations: {
          category: true,
          redRegistration: { athlete: true },
          blueRegistration: { athlete: true },
        },
      });
      if (!match) throw new NotFoundException('MATCH_NOT_FOUND');
      if (match.status === 'BYE') throw new ConflictException('MATCH_IS_BYE');
      if (!match.redRegistration || !match.blueRegistration) {
        throw new ConflictException('MATCH_NOT_READY');
      }
      if (match.category.bracketState !== 'PUBLISHED') {
        throw new ConflictException('BRACKET_NOT_PUBLISHED');
      }
      // Kết quả từ sân (có openId): kiểm lại "trận còn trong lịch công bố" dưới khóa giải, vì giữa lúc
      // applyScoringResult kiểm và lúc khóa, BTC có thể vừa công bố lại lịch và gỡ trận khỏi sàn.
      if (openId !== undefined && match.slotId === null) {
        throw new ConflictException('MATCH_NOT_PUBLISHED');
      }
      const isKnockout = match.category.bracketType === 'SINGLE_ELIMINATION';
      const next =
        match.nextMatchId === null
          ? null
          : await manager.findOne(Match, { where: { id: match.nextMatchId } });
      let nextState: INextMatchState | null = null;
      if (next) {
        const totalRounds =
          (await manager.maximum(Match, 'roundNumber', {
            categoryId: match.categoryId,
          })) ?? next.roundNumber;
        nextState = {
          status: next.status,
          redRegistrationId: next.redRegistrationId,
          blueRegistrationId: next.blueRegistrationId,
          roundLabel: formatRoundLabel(
            isKnockout,
            totalRounds,
            next.roundNumber,
          ),
          boutNumber: next.boutNumber,
        };
      }
      const winner =
        input.winCorner === 'RED'
          ? match.redRegistration
          : match.blueRegistration;
      // tính người thắng vào góc nào
      const { nextCornerValue, notices } = planResultChanges(
        match,
        nextState,
        input.winCorner,
        getRegistrationPerson(winner).name,
        isKnockout,
      );

      await manager.update(
        Match,
        { id, deletedAt: IsNull() },
        {
          status: 'FINISHED',
          winCorner: input.winCorner,
          resultType: input.resultType,
          finishRound: input.finishRound,
          finishTime: input.finishTime,
          winMethodDesc: input.description,
          // Kết quả từ sân (E1) ghi luôn mã lần bắt đầu; BTC nhập tay không truyền openId nên mã đang lưu giữ nguyên.
          ...(openId === undefined ? {} : { openId }),
        },
      );
      if (next) {
        const nextWhere = { id: next.id, deletedAt: IsNull() };
        if (match.nextCorner === 'RED') {
          await manager.update(Match, nextWhere, {
            redRegistrationId: nextCornerValue,
          });
        } else {
          await manager.update(Match, nextWhere, {
            blueRegistrationId: nextCornerValue,
          });
        }
      }
      return notices;
    });
  }

  // Ghi kết quả trận sân gửi qua E1; trả 'applied' (đã ghi) hoặc 'duplicate' (tin trùng, bỏ qua).
  // Lỗi 404, 409 ném ra để consumer chuyển tin vào DLQ.
  async applyScoringResult(
    event: IMatchFinishedEvent,
  ): Promise<'applied' | 'duplicate'> {
    // Bước 1: đọc trận và kết quả đang lưu. Không có trận → 404 MATCH_NOT_FOUND.
    const match = await this.matches.findOne({
      where: { id: event.matchId },
      select: {
        id: true,
        slotId: true,
        status: true,
        winCorner: true,
        resultType: true,
        finishRound: true,
        finishTime: true,
        winMethodDesc: true,
      },
    });
    if (!match) throw new NotFoundException('MATCH_NOT_FOUND');
    // Bước 2: chỉ nhận trận đã có trong lịch công bố (trận sân đang chấm). Chưa có → 409 MATCH_NOT_PUBLISHED.
    if (match.slotId === null) {
      throw new ConflictException('MATCH_NOT_PUBLISHED');
    }
    // Bước 3: trận đã xong với đúng kết quả này (sân gửi lại tin) → 'duplicate', không ghi gì. Kiểm ngoài khóa giải vẫn
    // an toàn vì consumer xử lý từng tin một (prefetch 1, chỉ một competition nghe).
    const input: IRecordResultInput = {
      winCorner: event.winCorner,
      resultType: event.resultType,
      finishRound: event.finishRound,
      finishTime: event.finishTime,
      description: event.description,
    };
    if (decideScoringResult(match, input) === 'duplicate') return 'duplicate';
    // Bước 4: ghi kết quả kèm mã lần bắt đầu, đè cả kết quả BTC đã nhập (sân là nơi chấm thật) → 'applied'.
    await this.recordResult(event.matchId, input, event.openId);
    return 'applied';
  }

  // Lệnh "bắt đầu trận" từ sân (S1 match.start): chuyển trận sang đang đấu và lưu mã lần bắt đầu.
  // Có đổi hay không do planMatchStart quyết. Trả về trạng thái trận sau khi xử lý để sân biết kết quả.
  async startFromScoring({
    matchId,
    openId,
  }: IMatchOpeningRequest): Promise<IMatchOpeningReply> {
    return this.changeOpening(matchId, (match) =>
      planMatchStart(match, openId) ? { status: 'FIGHTING', openId } : null,
    );
  }

  // Lệnh "hủy bắt đầu" từ sân (S1 match.abort): đưa trận về chờ đấu và xóa mã, chỉ khi mã gửi tới đúng là mã đang lưu.
  // Mã không khớp (lệnh cũ tới muộn) thì giữ nguyên trận.
  async abortFromScoring({
    matchId,
    openId,
  }: IMatchOpeningRequest): Promise<IMatchOpeningReply> {
    return this.changeOpening(matchId, (match) =>
      planMatchAbort(match, openId)
        ? { status: 'SCHEDULED', openId: null }
        : null,
    );
  }

  // Phần chung của bắt đầu và hủy bắt đầu trận: `plan` quyết đổi gì (null là không đổi); trả trạng thái và mã đang lưu
  // sau khi xử lý. Không có trận thì 404 MATCH_NOT_FOUND.
  private async changeOpening(
    id: number,
    plan: (
      match: Match,
    ) => { status: MatchStatus; openId: string | null } | null,
  ): Promise<IMatchOpeningReply> {
    // Bước 1: tìm trận để biết thuộc giải nào. Không có → 404.
    const found = await this.matches.findOne({
      where: { id },
      select: { id: true, eventId: true },
    });
    if (!found) throw new NotFoundException('MATCH_NOT_FOUND');
    return this.dataSource.transaction(async (manager) => {
      // Bước 2: khóa giải, để lệnh này và lệnh khác tới cùng lúc (ví dụ BTC đang nhập kết quả) chạy lần lượt.
      await manager.findOne(Event, {
        where: { id: found.eventId },
        lock: { mode: 'pessimistic_write' },
      });
      // Bước 3: đọc lại trận sau khi khóa, vì trong lúc chờ khóa trận có thể vừa bị người khác đổi.
      const match = await manager.findOne(Match, { where: { id } });
      if (!match) throw new NotFoundException('MATCH_NOT_FOUND');
      // Bước 4: hỏi `plan` có đổi gì không; có thì ghi.
      const change = plan(match);
      if (change) {
        await manager.update(Match, { id, deletedAt: IsNull() }, change);
      }
      // Bước 5: trả trạng thái sau khi xử lý, ví dụ { matchId: 52, status: 'FIGHTING', openId: 'open-a' }.
      const after = change ?? { status: match.status, openId: match.openId };
      return { matchId: id, status: after.status, openId: after.openId };
    });
  }
}

/**
 * Tính thay đổi khi ghi kết quả `target` với góc thắng `winCorner`: giá trị mới của góc `target.nextCorner` ở trận kế
 * (`null` khi không có trận kế) và các thông báo cho BTC. Trận kế đã đấu hoặc đang đấu mà góc đó đang là người khác
 * người thắng mới → 409 NEXT_MATCH_STARTED (không đổi người ở trận đã đấu).
 */
export function planResultChanges(
  target: IResultTarget,
  nextMatch: INextMatchState | null,
  winCorner: Corner,
  winnerName: string,
  isKnockout: boolean,
): { nextCornerValue: number | null; notices: INotice[] } {
  const winnerId =
    winCorner === 'RED' ? target.redRegistrationId : target.blueRegistrationId;
  const notices: INotice[] = [];
  if (nextMatch) {
    const current =
      target.nextCorner === 'RED'
        ? nextMatch.redRegistrationId
        : nextMatch.blueRegistrationId;
    // Trận kế đã đấu hoặc đang đấu: người ở góc đó không còn đổi được.
    const started =
      nextMatch.status === 'FIGHTING' || nextMatch.status === 'FINISHED';
    if (started && current !== winnerId) {
      throw new ConflictException('NEXT_MATCH_STARTED');
    }
    notices.push({
      text: `Nhánh đấu đã cập nhật: ${winnerName} vào ${nextMatch.roundLabel.toLowerCase()} (trận #${nextMatch.boutNumber ?? 'chưa có số'}).`,
      tone: 'info',
    });
  } else if (isKnockout) {
    notices.push({
      text: 'Đây là trận chung kết: kết quả chung cuộc đã được ghi.',
      tone: 'info',
    });
  }
  notices.push({
    text: 'Màn chấm điểm của trọng tài đang mở không tự cập nhật — báo trọng tài tải lại. Màn khán giả tự làm mới theo chu kỳ.',
    tone: 'warn',
  });
  return { nextCornerValue: nextMatch ? winnerId : null, notices };
}

/**
 * Lệnh "bắt đầu trận" mang mã `openId` có làm đổi trận không: true là ghi "đang đấu + mã này", false là giữ nguyên.
 * Trận không bắt đầu được thì 409.
 */
export function planMatchStart(
  target: IOpeningTarget,
  openId: string,
): boolean {
  // Bước 1: trận BYE (miễn đấu) không có gì để đấu → 409 MATCH_IS_BYE.
  if (target.status === 'BYE') throw new ConflictException('MATCH_IS_BYE');
  // Bước 2: trận đã xong → false, trận chỉ đi một chiều, không quay lại đang đấu.
  if (target.status === 'FINISHED') return false;
  // Bước 3: trận đang đấu: cùng mã → false (sân gửi lại lệnh cũ); mã khác → true (laptop sân mở lại, lưu mã mới).
  if (target.status === 'FIGHTING') return target.openId !== openId;
  // Bước 4: trận chờ đấu phải có trong lịch công bố và đủ hai góc, không thì 409; đủ điều kiện → true.
  if (target.slotId === null)
    throw new ConflictException('MATCH_NOT_PUBLISHED');
  if (target.redRegistrationId === null || target.blueRegistrationId === null) {
    throw new ConflictException('MATCH_NOT_READY');
  }
  return true;
}

/**
 * Lệnh "hủy bắt đầu" mang mã `openId` có đưa trận về chờ đấu không: chỉ khi trận đang đấu và mã khớp mã đang lưu.
 * Ví dụ trận đang lưu mã B2, lệnh hủy mang mã A1 của lần bắt đầu trước tới muộn → false, không phá lần bắt đầu B2.
 */
export function planMatchAbort(
  target: IOpeningTarget,
  openId: string,
): boolean {
  return target.status === 'FIGHTING' && target.openId === openId;
}

/**
 * Kết quả `incoming` từ sân (E1) có phải ghi không: 'apply' là ghi, 'duplicate' là tin trùng, bỏ qua.
 */
export function decideScoringResult(
  current: IScoringResultTarget,
  incoming: IRecordResultInput,
): 'apply' | 'duplicate' {
  // Bước 1: trùng khi trận đã xong với đúng 5 trường kết quả. Không so mã lần bắt đầu: sân mở lại laptop (mã mới) rồi
  // gửi lại cùng kết quả vẫn là tin trùng.
  const same =
    current.status === 'FINISHED' &&
    current.winCorner === incoming.winCorner &&
    current.resultType === incoming.resultType &&
    current.finishRound === incoming.finishRound &&
    current.finishTime === incoming.finishTime &&
    current.winMethodDesc === incoming.description;
  // Bước 2: còn lại luôn ghi, kể cả khi đè kết quả BTC nhập tay (sân là nơi chấm thật).
  return same ? 'duplicate' : 'apply';
}
