import { Inject, Injectable } from '@nestjs/common';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import {
  CORNERS,
  COUNTER_FIELDS,
  FINISH_TYPES,
  judgeScoreKey,
  SCORE_RULES,
  WARNING_MAX,
} from '../../common/constants';
import { MatchesService } from './matches.service';
import { appendAudit, defaultSheet, judgePos } from './matches.utils';
import type {
  Corner,
  CounterField,
  FinishType,
  IScoreUpdate,
  JudgeAck,
  ScoreSheet,
  SheetRejectCode,
} from './types/matches.types';

/** Thay đổi một lệnh phiếu muốn ghi: các trường HSET (null = không đổi gì) và dòng nhật ký (nếu có). */
type SheetChange =
  { changes: ScoreSheet | null; audit?: string } | { reject: SheetRejectCode };

// Phiếu điểm một ghế một hiệp (`venue:match:<id>:R:<r>:J:<judgeId>:score`), luật chép từ lõi chấm MMA (mma-be:
// config/constants/redis.js SCORE_DEFAULTS, helpers/socket/on-update-score.js computeDerived). Thêm so với MMA:
// red_/blue_finish_type (KO | TKO | SUB | rỗng) để bảng chấm hiện đúng nút giám định đã bấm; red_/blue_finishes vẫn
// như MMA (1 = góc này thắng sớm): ghi trực tiếp 0 | 1 được, chọn finish_type thì venue đặt theo.
// Giám định chỉ ghi được phiếu của judgeId trong phiên socket, nên máy J2 không chạm được phiếu J1.
@Injectable()
export class ScoresService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly matchesService: MatchesService,
  ) {}

  // score_update: một trường, giá trị tuyệt đối, vào phiếu của chính judgeId ở hiệp hiện hành.
  scoreUpdate(judgeId: string, update: IScoreUpdate): Promise<JudgeAck> {
    return this.onOwnSheet(judgeId, update.round, (sheet) =>
      applyScoreUpdate(sheet, update),
    );
  }

  // score_submit: nộp phiếu; đã nộp thì chỉ xác nhận lại.
  submit(judgeId: string, round: number): Promise<JudgeAck> {
    return this.onOwnSheet(judgeId, round, (sheet, pos) => {
      const result = submitSheet(sheet, Date.now());
      if ('reject' in result || !result.changes) return result;
      return {
        changes: result.changes,
        audit: `${pos} gửi điểm hiệp ${round}`,
      };
    });
  }

  // score_reopen: mở lại phiếu đã nộp, chưa duyệt.
  reopen(judgeId: string, round: number): Promise<JudgeAck> {
    return this.onOwnSheet(judgeId, round, (sheet, pos) => {
      const result = reopenSheet(sheet);
      if ('reject' in result) return result;
      return {
        changes: result.changes,
        audit: `${pos} mở lại phiếu hiệp ${round} để sửa`,
      };
    });
  }

  // Khung chung của lệnh phiếu: trận đang chấm, judgeId còn ngồi ghế, round là hiệp đang chấm; đọc phiếu (chưa có
  // thì phiếu mặc định), áp thay đổi, ghi và báo tab.
  private onOwnSheet(
    judgeId: string,
    round: number,
    change: (sheet: ScoreSheet, pos: string) => SheetChange,
  ): Promise<JudgeAck> {
    return this.matchesService.exclusive(async () => {
      const current = await this.matchesService.readCurrent();
      if (!current || current.detail.status !== 'LIVE')
        return { ok: false, code: 'NO_MATCH_OPEN' };
      const seat = current.detail.judges.find((s) => s.judgeId === judgeId);
      if (!seat) return { ok: false, code: 'JUDGE_NOT_SEATED' };
      if (round !== current.detail.current_round)
        return { ok: false, code: 'ROUND_STALE' };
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

// Đọc payload score_update {round, <trường>: giá trị} như MMA (trường đầu tiên ngoài round). Sai trường, sai giá
// trị (số âm, không nguyên, cảnh cáo quá 3, finish_type lạ) → null.
export function parseScoreUpdate(payload: unknown): IScoreUpdate | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { round, ...fields } = payload as Record<string, unknown>;
  const entries = Object.entries(fields);
  if (!isPositiveInt(round) || entries.length !== 1) return null;
  const [field, value] = entries[0];
  const [corner, ...rest] = field.split('_');
  const name = rest.join('_');
  if (!CORNERS.includes(corner as Corner)) return null;
  if (name === 'finish_type') {
    const valid = value === '' || FINISH_TYPES.includes(value as FinishType);
    return valid ? { round, field, value: value as string } : null;
  }
  // finishes 0 | 1 ghi trực tiếp như MMA (máy chấm cũ); 0 thì bỏ luôn loại kết thúc.
  if (name === 'finishes')
    return value === 0 || value === 1 ? { round, field, value } : null;
  if (!COUNTER_FIELDS.includes(name as CounterField)) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0)
    return null;
  if (name === 'warning' && value > WARNING_MAX) return null;
  return { round, field, value };
}

// Payload {round} của score_submit / score_reopen.
export function parseRound(payload: unknown): number | null {
  const round = (payload as { round?: unknown } | null)?.round;
  return isPositiveInt(round) ? round : null;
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

// Mở lại phiếu đã nộp để sửa; chỉ khi chưa duyệt.
export function reopenSheet(
  sheet: ScoreSheet,
): { changes: ScoreSheet } | { reject: SheetRejectCode } {
  if (sheet.approved === 'true') return { reject: 'SHEET_APPROVED' };
  if (sheet.submitted !== 'true') return { reject: 'SHEET_NOT_SUBMITTED' };
  return { changes: { submitted: 'false', submitted_at: '0' } };
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}
