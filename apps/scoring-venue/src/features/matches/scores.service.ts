import { Inject, Injectable } from '@nestjs/common';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import {
  CORNERS,
  COUNTER_FIELDS,
  COUNTER_MAX,
  FINISH_TYPES,
  judgeScoreKey,
  matchDetailKey,
  matchScoreLiveKey,
  OUTBOX_KEY,
  SCORE_RULES,
  WARNING_MAX,
  WINNING_SCORE_MAX,
} from '../../common/constants';
import { isSeatPosition } from './judges.service';
import { MatchesService } from './matches.service';
import {
  appendAudit,
  defaultSheet,
  judgePos,
  liveEntry,
  liveFields,
} from './matches.utils';
import type {
  Corner,
  CounterField,
  FinishType,
  ICornerSheet,
  IJudgeSeat,
  ILiveJudgeEntry,
  IMatchDetail,
  IOutboxRound,
  IRoundJudgeSheet,
  IScoreLiveRound,
  IScoreUpdate,
  ISheetTarget,
  JudgeAck,
  RoundAck,
  RoundRejectCode,
  ScoreSheet,
  SheetRejectCode,
} from './types/matches.types';

/** Thay đổi một lệnh phiếu muốn ghi: các trường HSET (null = không đổi gì) và dòng nhật ký (nếu có). */
type SheetChange =
  { changes: ScoreSheet | null; audit?: string } | { reject: SheetRejectCode };

/** Kết quả duyệt hiệp: judgeId các ghế bị bỏ qua (gateway báo riêng máy của họ). */
type ApproveResult =
  { ok: true; skipped: string[] } | { ok: false; code: RoundRejectCode };

/** Bàn sửa điểm thắng hiệp của một ghế đã duyệt (score_edit); góc không gửi thì giữ nguyên. */
interface IScoreEdit {
  round: number;
  position: number;
  red?: number;
  blue?: number;
}

// Phiếu điểm một ghế một hiệp (`venue:match:<id>:R:<r>:J:<judgeId>:score`), luật chép từ lõi chấm MMA (mma-be:
// config/constants/redis.js SCORE_DEFAULTS, helpers/socket/on-update-score.js computeDerived). Thêm so với MMA:
// red_/blue_finish_type (KO | TKO | SUB | rỗng) để bảng chấm hiện đúng nút giám định đã bấm; red_/blue_finishes vẫn
// như MMA (1 = góc này thắng sớm): ghi trực tiếp 0 | 1 được, chọn finish_type thì venue đặt theo.
// Giám định chỉ ghi được phiếu của judgeId trong phiên socket, nên máy J2 không chạm được phiếu J1.
// Bàn duyệt cả hiệp vào `score:live` (on-approve-round-score.js), sửa điểm thắng đã duyệt (on-edit-approved-score.js),
// bật hiện lên màn chiếu (on-confirm-round.js); duyệt và sửa xếp lệnh `round` (SaveRoundDto) vào outbox.
@Injectable()
export class ScoresService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly matchesService: MatchesService,
  ) {}

  // score_update: một trường, giá trị tuyệt đối, vào phiếu của chính judgeId ở hiệp hiện hành.
  scoreUpdate(judgeId: string, update: IScoreUpdate): Promise<JudgeAck> {
    return this.onOwnSheet(judgeId, update, (sheet) =>
      applyScoreUpdate(sheet, update),
    );
  }

  // score_submit: nộp phiếu; đã nộp thì chỉ xác nhận lại.
  submit(judgeId: string, target: ISheetTarget): Promise<JudgeAck> {
    return this.onOwnSheet(judgeId, target, (sheet, pos) => {
      const result = submitSheet(sheet, Date.now());
      if ('reject' in result || !result.changes) return result;
      return {
        changes: result.changes,
        audit: `${pos} gửi điểm hiệp ${target.round}`,
      };
    });
  }

  // score_reopen: mở lại phiếu đã nộp, chưa duyệt.
  reopen(judgeId: string, target: ISheetTarget): Promise<JudgeAck> {
    return this.onOwnSheet(judgeId, target, (sheet, pos) => {
      const result = reopenSheet(sheet);
      if ('reject' in result) return result;
      return {
        changes: result.changes,
        audit: `${pos} mở lại phiếu hiệp ${target.round} để sửa`,
      };
    });
  }

  // score_approve: duyệt cả hiệp đang chấm như MMA. Ghế đã nộp được duyệt; ghế đã nộp rồi mở lại mà chưa gửi lại
  // (submitted_at > 0) được nộp thay bản mới nhất; ghế còn lại bị bỏ qua. Bảng điểm sang hiệp sau (hiệp cuối, hiệp
  // phụ thì giữ). Chỉ duyệt hiệp đang chấm: duyệt lại hiệp cũ sẽ kéo current_round lùi như MMA, muốn đổi điểm thì
  // dùng score_edit.
  approve(target: number, round: number): Promise<ApproveResult> {
    return this.matchesService.exclusive(async () => {
      const current = await this.matchesService.readCurrent();
      if (!current) return { ok: false, code: 'NO_MATCH_OPEN' };
      if (current.matchId !== target)
        return { ok: false, code: 'STALE_COMMAND' };
      const { matchId, detail } = current;
      if (detail.status === 'ENDED') return { ok: false, code: 'MATCH_ENDED' };
      if (current.live[round]) return { ok: false, code: 'ROUND_APPROVED' };
      if (round !== detail.current_round)
        return { ok: false, code: 'ROUND_NOT_CURRENT' };
      if (detail.judges.length === 0) return { ok: false, code: 'NO_JUDGES' };
      const seats = await Promise.all(
        detail.judges.map(async (seat) => {
          const stored = await this.redis.hGetAll(
            judgeScoreKey(matchId, round, seat.judgeId),
          );
          return { seat, sheet: stored.submitted ? stored : defaultSheet() };
        }),
      );
      const result = approveRound(round, seats, Date.now());
      const tx = this.redis.multi();
      for (const { seat, changes } of result.approved)
        tx.hSet(judgeScoreKey(matchId, round, seat.judgeId), changes);
      tx.hSet(
        matchScoreLiveKey(matchId),
        String(round),
        JSON.stringify(result.live),
      )
        .hSet(
          matchDetailKey(matchId),
          'current_round',
          String(nextScoringRound(round, detail)),
        )
        .rPush(
          OUTBOX_KEY,
          JSON.stringify(roundCommand(detail.open_id, matchId, result.live)),
        );
      appendAudit(tx, matchId, approveMessage(round, detail, result));
      await tx.exec();
      this.matchesService.notify();
      return {
        ok: true,
        skipped: result.skipped.map(({ seat }) => seat.judgeId),
      };
    });
  }

  // score_edit: bàn đổi điểm thắng hiệp (winning_score) của một ghế đã duyệt; điểm đếm giữ nguyên. Ghi lại phiếu,
  // score:live và gửi lại lệnh `round` của hiệp đó (writer ghi đè cùng hiệp).
  edit(target: number, edit: IScoreEdit): Promise<RoundAck> {
    return this.matchesService.exclusive(async () => {
      const current = await this.matchesService.readCurrent();
      if (!current) return { ok: false, code: 'NO_MATCH_OPEN' };
      if (current.matchId !== target)
        return { ok: false, code: 'STALE_COMMAND' };
      const { matchId, detail } = current;
      if (detail.status === 'ENDED') return { ok: false, code: 'MATCH_ENDED' };
      const live = current.live[edit.round];
      if (!live) return { ok: false, code: 'ROUND_NOT_APPROVED' };
      const found = Object.entries(live.judges).find(
        ([, entry]) => entry.position === edit.position,
      );
      if (!found) return { ok: false, code: 'SEAT_NOT_APPROVED' };
      const [judgeId, entry] = found;
      const changes: ScoreSheet = {};
      if (edit.red !== undefined) changes.red_winning_score = String(edit.red);
      if (edit.blue !== undefined)
        changes.blue_winning_score = String(edit.blue);
      const updated: IScoreLiveRound = {
        ...live,
        judges: { ...live.judges, [judgeId]: { ...entry, ...changes } },
      };
      const pos = judgePos(edit.position);
      const tx = this.redis
        .multi()
        .hSet(judgeScoreKey(matchId, edit.round, judgeId), changes)
        .hSet(
          matchScoreLiveKey(matchId),
          String(edit.round),
          JSON.stringify(updated),
        )
        .rPush(
          OUTBOX_KEY,
          JSON.stringify(roundCommand(detail.open_id, matchId, updated)),
        );
      appendAudit(
        tx,
        matchId,
        `Sửa điểm ${pos} ${roundLabel(edit.round, detail)}: ${winningText(entry)} → ${winningText(updated.judges[judgeId])}`,
        pos,
      );
      await tx.exec();
      this.matchesService.notify();
      return { ok: true };
    });
  }

  // confirm_round: bật / tắt hiện điểm hiệp đã duyệt lên màn chiếu (cờ confirmed trong score:live). Trận đã kết thúc
  // vẫn bật được để chiếu kết quả.
  confirm(
    target: number,
    round: number,
    confirmed: boolean,
  ): Promise<RoundAck> {
    return this.matchesService.exclusive(async () => {
      const current = await this.matchesService.readCurrent();
      if (!current) return { ok: false, code: 'NO_MATCH_OPEN' };
      if (current.matchId !== target)
        return { ok: false, code: 'STALE_COMMAND' };
      const live = current.live[round];
      if (!live) return { ok: false, code: 'ROUND_NOT_APPROVED' };
      if (live.confirmed === confirmed) return { ok: true };
      await this.redis.hSet(
        matchScoreLiveKey(current.matchId),
        String(round),
        JSON.stringify({ ...live, confirmed }),
      );
      this.matchesService.notify();
      return { ok: true };
    });
  }

  // Khung chung của lệnh phiếu: đúng trận đang chấm (kiểm trong hàng ghi, lệnh trễ của trận trước bị từ chối dù phiên
  // ghế đã chuyển sang trận mới), judgeId còn ngồi ghế, round là hiệp đang chấm và chưa duyệt; đọc phiếu (chưa có thì
  // phiếu mặc định), áp thay đổi, ghi và báo tab.
  private onOwnSheet(
    judgeId: string,
    target: ISheetTarget,
    change: (sheet: ScoreSheet, pos: string) => SheetChange,
  ): Promise<JudgeAck> {
    const { round } = target;
    return this.matchesService.exclusive(async () => {
      const current = await this.matchesService.readCurrent();
      if (!current) return { ok: false, code: 'NO_MATCH_OPEN' };
      if (target.matchId !== current.matchId)
        return { ok: false, code: 'STALE_COMMAND' };
      if (current.detail.status === 'ENDED')
        return { ok: false, code: 'MATCH_ENDED' };
      const seat = current.detail.judges.find((s) => s.judgeId === judgeId);
      if (!seat) return { ok: false, code: 'JUDGE_NOT_SEATED' };
      if (round !== current.detail.current_round)
        return { ok: false, code: 'ROUND_STALE' };
      // Hiệp chính cuối đã duyệt thì current_round đứng yên: ghế bị bỏ qua không được ghi vào hiệp đó nữa.
      if (current.live[round]) return { ok: false, code: 'SHEET_APPROVED' };
      const key = judgeScoreKey(current.matchId, round, judgeId);
      const stored = await this.redis.hGetAll(key);
      const sheet = stored.submitted ? stored : defaultSheet();
      const pos = judgePos(seat.position);
      const result = change(sheet, pos);
      if ('reject' in result) return { ok: false, code: result.reject };
      if (!result.changes) return { ok: true };
      const tx = this.redis.multi().hSet(key, { ...sheet, ...result.changes });
      if (result.audit)
        appendAudit(tx, current.matchId, result.audit, pos, pos);
      await tx.exec();
      this.matchesService.notify();
      return { ok: true };
    });
  }
}

// ── Hàm thuần trên HASH phiếu (mọi giá trị là chuỗi), không đọc Redis ──

// computeDerived của MMA: technical = plus_2point*2 + takedown + striking; chênh 0 → 10-10, ≤10 → 10-9, ≤20 → 10-8,
// >20 → 10-7; điểm thắng = max(0, điểm gốc − minus_point); ra biên ≥ 3 hoặc trừ điểm ≥ 2 → 0.
export function computeDerived(sheet: ScoreSheet): ScoreSheet {
  const num = (key: string) => parseInt(sheet[key] ?? '0', 10) || 0;
  const tech = {
    red: num('red_plus_2point') * 2 + num('red_takedown') + num('red_striking'),
    blue:
      num('blue_plus_2point') * 2 + num('blue_takedown') + num('blue_striking'),
  };
  const diff = Math.abs(tech.red - tech.blue);
  const loserScore = diff === 0 ? 10 : diff <= 10 ? 9 : diff <= 20 ? 8 : 7;
  const redWins = tech.red >= tech.blue;
  const winning = (corner: Corner, base: number) => {
    const disqualified =
      num(`${corner}_out_of_bound`) >= SCORE_RULES.OUT_OF_BOUND_LOSE ||
      num(`${corner}_minus_point`) >= SCORE_RULES.MINUS_POINT_DQ;
    return disqualified ? 0 : Math.max(0, base - num(`${corner}_minus_point`));
  };
  return {
    red_technical_score: String(tech.red),
    blue_technical_score: String(tech.blue),
    red_winning_score: String(winning('red', redWins ? 10 : loserScore)),
    blue_winning_score: String(winning('blue', redWins ? loserScore : 10)),
  };
}

// Đọc payload score_update {matchId, round, <trường>: giá trị} như MMA (đúng một trường ngoài matchId, round). Sai
// trường, sai giá trị (số âm, không nguyên, cảnh cáo quá 3, finish_type lạ) → null.
export function parseScoreUpdate(payload: unknown): IScoreUpdate | null {
  const target = parseSheetTarget(payload);
  if (!target) return null;
  const entries = Object.entries(payload as Record<string, unknown>).filter(
    ([key]) => key !== 'matchId' && key !== 'round',
  );
  if (entries.length !== 1) return null;
  const [field, value] = entries[0];
  const [corner, ...rest] = field.split('_');
  const name = rest.join('_');
  if (!CORNERS.includes(corner as Corner)) return null;
  if (name === 'finish_type') {
    const valid = value === '' || FINISH_TYPES.includes(value as FinishType);
    return valid ? { ...target, field, value: value as string } : null;
  }
  // finishes 0 | 1 ghi trực tiếp như MMA (máy chấm cũ); 0 thì bỏ luôn loại kết thúc.
  if (name === 'finishes')
    return value === 0 || value === 1 ? { ...target, field, value } : null;
  if (!COUNTER_FIELDS.includes(name as CounterField)) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0)
    return null;
  if (value > (name === 'warning' ? WARNING_MAX : COUNTER_MAX)) return null;
  return { ...target, field, value };
}

// Payload {matchId, round} của score_submit / score_reopen (lệnh phiếu của giám định).
export function parseSheetTarget(payload: unknown): ISheetTarget | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { matchId, round } = payload as Record<string, unknown>;
  return isPositiveInt(matchId) && isPositiveInt(round)
    ? { matchId, round }
    : null;
}

// Payload {round} của score_approve (bàn; matchId do khung lệnh bàn kiểm).
export function parseRound(payload: unknown): number | null {
  const round = (payload as { round?: unknown } | null)?.round;
  return isPositiveInt(round) ? round : null;
}

// Payload score_edit {round, position, red_winning_score?, blue_winning_score?} (như MMA, nhưng chỉ ghế bằng position:
// màn hình không có judgeId). Phải có ít nhất một góc, số nguyên 0–WINNING_SCORE_MAX.
export function parseScoreEdit(payload: unknown): IScoreEdit | null {
  const body = (payload ?? {}) as Record<string, unknown>;
  const { round, position } = body;
  if (!isPositiveInt(round) || !isSeatPosition(position)) return null;
  const score = (value: unknown) =>
    value === undefined
      ? undefined
      : typeof value === 'number' &&
          Number.isInteger(value) &&
          value >= 0 &&
          value <= WINNING_SCORE_MAX
        ? value
        : null;
  const red = score(body.red_winning_score);
  const blue = score(body.blue_winning_score);
  if (red === null || blue === null) return null;
  if (red === undefined && blue === undefined) return null;
  return { round, position, red, blue };
}

// Payload confirm_round {round, confirmed}.
export function parseConfirm(
  payload: unknown,
): { round: number; confirmed: boolean } | null {
  const body = (payload ?? {}) as { round?: unknown; confirmed?: unknown };
  return isPositiveInt(body.round) && typeof body.confirmed === 'boolean'
    ? { round: body.round, confirmed: body.confirmed }
    : null;
}

// Áp một lần bấm: trả các trường cần HSET (gồm 4 trường tính sẵn), hoặc mã từ chối.
export function applyScoreUpdate(
  sheet: ScoreSheet,
  update: IScoreUpdate,
): { changes: ScoreSheet } | { reject: SheetRejectCode } {
  if (sheet.approved === 'true') return { reject: 'SHEET_APPROVED' };
  if (sheet.submitted === 'true') return { reject: 'SHEET_SUBMITTED' };
  const changes: ScoreSheet = {};
  if (update.field.endsWith('_finish_type')) {
    // Một trận chỉ thắng sớm một góc: chọn góc này thì bỏ chọn góc kia (như bảng chấm FE).
    const corner = update.field.split('_')[0] as Corner;
    const other: Corner = corner === 'red' ? 'blue' : 'red';
    const type = String(update.value);
    changes[`${corner}_finish_type`] = type;
    changes[`${corner}_finishes`] = type ? '1' : '0';
    if (type) {
      changes[`${other}_finish_type`] = '';
      changes[`${other}_finishes`] = '0';
    }
  } else {
    changes[update.field] = String(update.value);
    if (update.field.endsWith('_finishes') && update.value === 0)
      changes[update.field.replace('_finishes', '_finish_type')] = '';
  }
  return {
    changes: { ...changes, ...computeDerived({ ...sheet, ...changes }) },
  };
}

// Nộp phiếu; đã nộp thì chỉ xác nhận lại (không đổi gì) như MMA.
export function submitSheet(
  sheet: ScoreSheet,
  now: number,
): { changes: ScoreSheet | null } | { reject: SheetRejectCode } {
  if (sheet.approved === 'true') return { reject: 'SHEET_APPROVED' };
  if (sheet.submitted === 'true') return { changes: null };
  return { changes: { submitted: 'true', submitted_at: String(now) } };
}

// Mở lại phiếu đã nộp để sửa; chỉ khi chưa duyệt. Giữ submitted_at như MMA: bàn duyệt mà máy chưa gửi lại thì venue
// nộp thay bản mới nhất thay vì bỏ qua ghế.
export function reopenSheet(
  sheet: ScoreSheet,
): { changes: ScoreSheet } | { reject: SheetRejectCode } {
  if (sheet.approved === 'true') return { reject: 'SHEET_APPROVED' };
  if (sheet.submitted !== 'true') return { reject: 'SHEET_NOT_SUBMITTED' };
  return { changes: { submitted: 'false' } };
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

interface ISeatSheet {
  seat: IJudgeSeat;
  sheet: ScoreSheet;
}

// Chia ghế khi duyệt hiệp: nộp rồi (hoặc nộp rồi mở lại) → duyệt, kèm trường cần ghi vào phiếu; còn lại → bỏ qua.
// Dựng giá trị score:live[round] từ phiếu đã chốt.
export function approveRound(
  round: number,
  seats: ISeatSheet[],
  now: number,
): {
  live: IScoreLiveRound;
  approved: (ISeatSheet & { changes: ScoreSheet })[];
  skipped: ISeatSheet[];
} {
  const approvedAt = String(now);
  const approved: (ISeatSheet & { changes: ScoreSheet })[] = [];
  const skipped: ISeatSheet[] = [];
  for (const entry of seats) {
    const { sheet } = entry;
    const reopened =
      sheet.submitted !== 'true' && Number(sheet.submitted_at) > 0;
    if (sheet.submitted !== 'true' && !reopened) {
      skipped.push(entry);
      continue;
    }
    const changes: ScoreSheet = { approved: 'true', approved_at: approvedAt };
    if (reopened)
      Object.assign(changes, { submitted: 'true', submitted_at: approvedAt });
    approved.push({ ...entry, changes });
  }
  const byJudge = (list: ISeatSheet[], extra: Record<string, string> = {}) =>
    Object.fromEntries(
      list.map(({ seat, sheet }) => [
        seat.judgeId,
        { ...liveEntry(seat, sheet), ...extra },
      ]),
    );
  return {
    live: {
      round,
      isPublic: false,
      confirmed: false,
      judges: byJudge(approved, { approved_at: approvedAt }),
      skipped: byJudge(skipped),
    },
    approved,
    skipped,
  };
}

// resolveNextRound của MMA: hiệp chính chưa cuối → hiệp sau; hiệp cuối → giữ max_round; hiệp phụ → giữ.
export function nextScoringRound(round: number, detail: IMatchDetail): number {
  if (detail.has_ot && round >= detail.max_round) return round;
  return round < detail.max_round ? round + 1 : detail.max_round;
}

// Lệnh `round` cho writer: mọi ghế của hiệp (được duyệt và bị bỏ qua), xếp theo ghế.
export function roundCommand(
  openId: string,
  matchId: number,
  live: IScoreLiveRound,
): IOutboxRound {
  const sheets = (list: Record<string, ILiveJudgeEntry>, skipped: boolean) =>
    Object.values(list).map((entry): IRoundJudgeSheet => ({
      seat: judgePos(entry.position),
      name: entry.name,
      skipped,
      red: cornerSheet(entry, 'red'),
      blue: cornerSheet(entry, 'blue'),
    }));
  return {
    kind: 'round',
    matchId,
    round: live.round,
    body: {
      openId,
      judges: [
        ...sheets(live.judges, false),
        ...sheets(live.skipped, true),
      ].sort((a, b) => a.seat.localeCompare(b.seat)),
    },
  };
}

// Điểm một góc theo tên trường CornerSheetDto của writer.
function cornerSheet(entry: ILiveJudgeEntry, corner: Corner): ICornerSheet {
  const sheet = liveFields(entry);
  const num = (field: string) =>
    parseInt(sheet[`${corner}_${field}`] ?? '0', 10) || 0;
  return {
    out_of_bound: num('out_of_bound'),
    minus_point: num('minus_point'),
    plus_2point: num('plus_2point'),
    takedown: num('takedown'),
    striking: num('striking'),
    finishes: num('finishes'),
    warning: num('warning'),
    technical: num('technical_score'),
    winning: num('winning_score'),
  };
}

function roundLabel(round: number, detail: IMatchDetail): string {
  return round === detail.ot_round ? 'hiệp phụ' : `hiệp ${round}`;
}

function winningText(entry: ILiveJudgeEntry): string {
  return `${entry.red_winning_score ?? 0}-${entry.blue_winning_score ?? 0}`;
}

// "Duyệt điểm hiệp 1: J1, J2 · bỏ qua J3".
function approveMessage(
  round: number,
  detail: IMatchDetail,
  result: ReturnType<typeof approveRound>,
): string {
  const seats = (list: ISeatSheet[]) =>
    list
      .map(({ seat }) => judgePos(seat.position))
      .sort()
      .join(', ');
  const head = `Duyệt điểm ${roundLabel(round, detail)}: ${seats(result.approved) || 'không ghế nào gửi'}`;
  return result.skipped.length
    ? `${head} · bỏ qua ${seats(result.skipped)}`
    : head;
}
