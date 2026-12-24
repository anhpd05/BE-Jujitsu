// Hợp đồng giữa scoring và competition: MỌI THỨ hai bên nói với nhau
// - Tên lệnh TCP (S1, gói ngày) và tên queue RabbitMQ (E1).
// - Khuôn dữ liệu gửi đi, trả về, khuôn lỗi.
// File không import gì: bên nào import cũng không kéo theo thư viện Nest. Lệnh mới ở đợt 3–4 thêm vào đây.
// Cách gửi nhận (queue, ack/nack, đổi lỗi) ở rabbitmq-tcp.transport.ts.

/** S1: scoring writer → competition, bắt đầu trận (chờ đấu → đang đấu), kèm mã lần mở. */
export const MATCH_START = 'match.start';
/** S1: hủy bắt đầu trận (đang đấu → chờ đấu) khi mã lần mở khớp. */
export const MATCH_ABORT = 'match.abort';
/** S1: gói dữ liệu một ngày thi đấu đã công bố. */
export const DAY_PACKAGE_GET = 'day-package.get';
/** Trận có được cho khán giả xem điểm không (scoring hỏi trước khi trả hoặc đẩy điểm ra app). */
export const MATCH_PUBLIC_CHECK = 'match.public-check';
/** E1: pattern của tin "trận đã xong" gửi qua RabbitMQ. */
export const MATCH_FINISHED = 'match.finished';
/** Queue E1 competition nghe; tin lỗi vào `${MATCH_FINISHED_QUEUE}.dlq`. */
export const MATCH_FINISHED_QUEUE = 'competition.match-finished';

// ---- Khuôn dữ liệu: S1 (TCP), gói ngày (TCP), E1 (RabbitMQ) ----

export type ScoringCorner = 'RED' | 'BLUE';
export type ScoringMatchStatus = 'SCHEDULED' | 'FIGHTING' | 'FINISHED' | 'BYE';
export type ScoringResultType =
  'KO' | 'TKO' | 'SUBMISSION' | 'DECISION' | 'WALKOVER';

/** S1 match.start / match.abort: trận và mã lần mở do laptop sân sinh. */
export interface IMatchOpeningRequest {
  matchId: number;
  openId: string;
}

/** Trả lời S1: trạng thái và mã lần mở đang lưu sau khi xử lý. */
export interface IMatchOpeningReply {
  matchId: number;
  status: ScoringMatchStatus;
  openId: string | null;
}

/** Lỗi trả qua TCP: `code` là mã lỗi (MATCH_NOT_FOUND…), `status` theo HTTP, `fields` khi payload sai. */
export interface IRpcError {
  code: string;
  status?: number;
  fields?: string[];
}

/** day-package.get: giải và số thứ tự ngày (1, 2…). */
export interface IDayPackageRequest {
  eventId: number;
  day: number;
}

/** match.public-check: trận cần hỏi. */
export interface IMatchPublicCheckRequest {
  matchId: number;
}

/** Trả lời match.public-check. Trận không tồn tại cũng là false: bên hỏi không phân biệt được với trận bị ẩn. */
export interface IMatchPublicCheckReply {
  isPublic: boolean;
}

/** Một góc trong gói ngày. `known` false là góc chưa có người (chờ người thắng trận trước). */
export interface IDayPackageSide {
  name: string;
  club: string;
  known: boolean;
}

/** Một trận trong gói ngày. */
export interface IDayPackageMatch {
  id: number;
  bout: number | null;
  category_name: string;
  round_label: string;
  status: ScoringMatchStatus;
  round_count: number;
  round_seconds: number;
  red: IDayPackageSide;
  blue: IDayPackageSide;
}

/** Một sàn trong gói ngày: `started` = đã có trận đang đấu hoặc đã đấu; trận theo thứ tự hàng chờ. */
export interface IDayPackageSlot {
  id: number;
  name: string;
  start_time: string;
  started: boolean;
  matches: IDayPackageMatch[];
}

/** Gói dữ liệu một ngày thi đấu đã công bố. `published_at` ISO, null nếu giải chưa công bố lần nào. */
export interface IDayPackage {
  event_id: number;
  event_name: string;
  day: number;
  date: string;
  published_at: string | null;
  slots: IDayPackageSlot[];
}

/** E1 match.finished: kết quả trận từ sân. */
export interface IMatchFinishedEvent {
  matchId: number;
  openId: string;
  winCorner: ScoringCorner;
  resultType: ScoringResultType | null;
  finishRound: number | null;
  finishTime: string | null;
  description: string | null;
}
