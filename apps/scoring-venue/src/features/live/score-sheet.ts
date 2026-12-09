// Phiếu điểm một ghế một hiệp, luật chép từ lõi chấm MMA (mma-be: config/constants/redis.js SCORE_DEFAULTS,
// helpers/socket/on-update-score.js computeDerived). Hàm thuần trên HASH Redis (mọi giá trị là chuỗi), không đọc Redis.
// Thêm so với MMA: red_/blue_finish_type (KO | TKO | SUB | rỗng) để bảng chấm hiện đúng nút giám định đã bấm;
// red_/blue_finishes vẫn như MMA (1 = góc này thắng sớm): ghi trực tiếp 0 | 1 được như MMA, chọn finish_type thì venue
// đặt theo.

export const CORNERS = ['red', 'blue'] as const;
export type Corner = (typeof CORNERS)[number];

// Các trường đếm giám định ghi trực tiếp (MUTABLE_SCORE_FIELDS của MMA); finishes (0 | 1) và finish_type xử lý riêng.
export const COUNTER_FIELDS = [
  'out_of_bound',
  'minus_point',
  'warning',
  'plus_2point',
  'takedown',
  'striking',
] as const;
export type CounterField = (typeof COUNTER_FIELDS)[number];

export const FINISH_TYPES = ['KO', 'TKO', 'SUB'] as const;
export type FinishType = (typeof FINISH_TYPES)[number];

// Cảnh cáo tối đa mỗi góc mỗi hiệp; ra biên ≥ 3 thì thua, trừ điểm ≥ 2 thì truất quyền (điểm thắng về 0).
export const WARNING_MAX = 3;
export const SCORE_RULES = { OUT_OF_BOUND_LOSE: 3, MINUS_POINT_DQ: 2 };

/** HASH phiếu như lưu trong Redis. */
export type ScoreSheet = Record<string, string>;

/** Lý do từ chối lệnh phiếu, FE hiện câu báo theo mã. */
export type SheetRejectCode =
  'SHEET_APPROVED' | 'SHEET_SUBMITTED' | 'SHEET_NOT_SUBMITTED';

/** Một lần bấm của giám định: đúng một trường, giá trị tuyệt đối. */
export interface IScoreUpdate {
  round: number;
  field: string;
  value: number | string;
}

// Phiếu mới của một ghế một hiệp: mọi trường 0, điểm thắng mặc định 10-10, chưa nộp, chưa duyệt.
export function defaultSheet(): ScoreSheet {
  const sheet: ScoreSheet = {};
  for (const corner of CORNERS) {
    for (const field of COUNTER_FIELDS) sheet[`${corner}_${field}`] = '0';
    sheet[`${corner}_finishes`] = '0';
    sheet[`${corner}_finish_type`] = '';
    sheet[`${corner}_technical_score`] = '0';
    sheet[`${corner}_winning_score`] = '10';
  }
  return {
    ...sheet,
    submitted: 'false',
    submitted_at: '0',
    approved: 'false',
    approved_at: '0',
  };
}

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

/** Số đếm của một góc theo tên trường FE (Stats ở features/scoring/live-scoring/model.ts). */
export interface ICornerStats {
  oob: number;
  minus: number;
  warn: number;
  plus2: number;
  td: number;
  str: number;
  fin: '' | FinishType;
}

export function cornerStats(sheet: ScoreSheet, corner: Corner): ICornerStats {
  const num = (field: CounterField) =>
    parseInt(sheet[`${corner}_${field}`] ?? '0', 10) || 0;
  return {
    oob: num('out_of_bound'),
    minus: num('minus_point'),
    warn: num('warning'),
    plus2: num('plus_2point'),
    td: num('takedown'),
    str: num('striking'),
    fin: (sheet[`${corner}_finish_type`] ?? '') as ICornerStats['fin'],
  };
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}
