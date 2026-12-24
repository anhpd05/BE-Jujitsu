import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import {
  OUTBOX_ERROR_KEY,
  OUTBOX_KEY,
  OUTBOX_WARNING_KEY,
  OUTBOX_REQUEST_TIMEOUT_MS,
  OUTBOX_RETRY_BASE_MS,
  OUTBOX_IDLE_CHECK_MS,
  OUTBOX_RETRY_MAX_MS,
  VENUE_KEY_HEADER,
} from '../../common/constants';
import { MatchesService } from './matches.service';
import type { IOutboxStatus, OutboxItem } from './types/matches.types';

// Gửi hàng lệnh `venue:outbox` lên writer (kênh V của apps/scoring) khi OUTBOX_SEND=on. Một vòng gửi duy nhất, luôn gửi
// lệnh đầu hàng trước nên writer nhận đúng thứ tự open → round… → finish (hoặc open → abort khi bàn rời sàn) của từng
// trận:
//   - 2xx kèm xác nhận JSON của writer đúng trận: bỏ lệnh khỏi hàng, gửi lệnh kế;
//   - mất mạng, quá giờ, 5xx, 408, 429: giữ lệnh, gửi lại sau 1, 2, 4, 8 rồi 15 giây (writer nhận lại cùng lệnh vô hại:
//     open cùng openId không đổi gì, round ghi đè hiệp, finish y hệt coi như gửi lại);
//   - lệnh rời trận bị 409 STALE_OPEN_ID (trên cloud trận đang thuộc lần mở khác, không có gì của laptop để hoàn tác):
//     bỏ lệnh, ghi cảnh báo vào `venue:outbox:warning` cho bàn, gửi tiếp lệnh kế (hàng không dừng);
//   - 4xx khác, 3xx (WRITER_URL sai), 2xx không phải xác nhận của writer: ghi lý do vào `venue:outbox:error` và dừng
//     hàng tới khi bàn bấm "Gửi lại".
// Ngoài vòng này chỉ `outbox skip` của script bỏ lệnh đầu hàng, và chỉ khi hàng đang dừng (không có lệnh đang gửi).
// Rủi ro đã biết: phiếu hiệp gửi lại sau khi quá giờ chờ có thể tới writer sau bản bàn vừa sửa của cùng hiệp; writer
// ghi đè theo thứ tự tới, không theo phiên bản (sửa cần đổi writer, ngoài phạm vi đợt 4).
@Injectable()
export class OutboxService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(OutboxService.name);
  private readonly enabled: boolean;
  private readonly writerUrl: string;
  private readonly venueKey: string;
  private running = false;
  // Có thay đổi trong lúc vòng đang chạy: chạy thêm một lượt để không sót lệnh vừa xếp.
  private again = false;
  private retryTimer: NodeJS.Timeout | undefined;
  private idleTimer: NodeJS.Timeout | undefined;
  private failures = 0;
  private destroyed = false;
  private unsubscribe: (() => void) | undefined;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly matchesService: MatchesService,
    config: ConfigService,
  ) {
    this.enabled = config.getOrThrow<string>('OUTBOX_SEND') === 'on';
    this.writerUrl = config.getOrThrow<string>('WRITER_URL');
    this.venueKey = config.getOrThrow<string>('VENUE_API_KEY');
  }

  // Khởi động: gửi các lệnh còn tồn từ lần chạy trước, rồi gửi mỗi khi trận đổi (lệnh mới được xếp trong cùng lần ghi).
  // Thêm nhịp tự kiểm hàng: lệnh đã ghi vào Redis mà venue không kịp báo (Redis rớt ngay sau EXEC) vẫn được gửi.
  onApplicationBootstrap() {
    if (!this.enabled) return; // OUTBOX_SEND=off thì không chạy gì
    this.unsubscribe = this.matchesService.onChange(() => this.kick()); // (1) có thay đổi thì gửi ngay
    this.idleTimer = setInterval(() => this.kick(), OUTBOX_IDLE_CHECK_MS); // (2) tự kiểm hàng mỗi 15 giây
    this.kick(); // (3) vừa khởi động thì gửi lệnh còn tồn
  }

  onModuleDestroy() {
    this.destroyed = true;
    this.unsubscribe?.();
    clearTimeout(this.retryTimer);
    clearInterval(this.idleTimer);
  }

  // Bàn bấm "Gửi lại": bỏ lỗi đang dừng hàng, bỏ thời gian chờ và gửi lại lệnh đầu hàng ngay.
  async retry(): Promise<IOutboxStatus> {
    await this.redis.del(OUTBOX_ERROR_KEY);
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.failures = 0;
    this.matchesService.notify();
    this.kick();
    return this.matchesService.outboxStatus();
  }

  // Bàn bấm "Đã xem" cảnh báo lệnh đã bị bỏ: xóa cảnh báo, các tab nhận `state` mới.
  async clearWarning(): Promise<IOutboxStatus> {
    await this.redis.del(OUTBOX_WARNING_KEY);
    this.matchesService.notify();
    return this.matchesService.outboxStatus();
  }

  // Đánh thức vòng gửi. Đang chờ gửi lại thì để hẹn giờ tự chạy, không gửi dồn theo mỗi thao tác trên bàn.
  private kick() {
    if (!this.enabled || this.destroyed || this.retryTimer) return;
    void this.drain();
  }

  private async drain() {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.again = false;
        while (!this.destroyed && (await this.sendHead()));
      } while (this.again && !this.destroyed && !this.retryTimer);
    } finally {
      this.running = false;
    }
  }

  // Gửi lệnh đầu hàng. true: đã gửi xong, gửi tiếp; false: hàng rỗng, đang dừng vì lỗi, hoặc đã hẹn gửi lại.
  private async sendHead(): Promise<boolean> {
    try {
      // nếu có lỗi đang dừng hàng thì không gửi gì, để bàn bấm "Gửi lại" trước khi gửi tiếp.
      if (await this.redis.get(OUTBOX_ERROR_KEY)) return false;

      // đọc lệnh đầu hàng (lệnh mới xếp vào cuối hàng, Redis lpush → lindex 0). Nếu không có lệnh thì vòng gửi xong.
      const raw = await this.redis.lIndex(OUTBOX_KEY, 0);
      if (raw === null) return false;
      const item = JSON.parse(raw) as OutboxItem;
      // hàm call 4 in 1
      const outcome = await this.deliver(item); ////
      if (outcome.kind === 'retry') {
        this.scheduleRetry(outcome.reason);
        return false;
      }
      if (outcome.kind === 'stop') {
        await this.redis.set(OUTBOX_ERROR_KEY, outcome.message);
        this.logger.error(outcome.message);
        this.matchesService.notify();
        return false;
      }
      if (outcome.kind === 'skip') {
        // Ghi cảnh báo trước khi bỏ lệnh: venue chết giữa hai bước thì lần sau gửi lại lệnh này, bị bỏ lần nữa, vô hại.
        await this.redis.set(OUTBOX_WARNING_KEY, outcome.warning);
        await this.redis.lPop(OUTBOX_KEY);
        this.failures = 0;
        this.logger.warn(outcome.warning);
        this.matchesService.notify();
        return true;
      }
      await this.redis.lPop(OUTBOX_KEY);
      this.failures = 0;
      this.logger.log(`Đã gửi ${describeItem(item)}`);
      this.matchesService.notify();
      return true;
    } catch (error) {
      // Redis lỗi giữa chừng: thử lại cả lượt sau, lệnh vẫn nằm trong hàng.
      this.scheduleRetry((error as Error).message);
      return false;
    }
  }

  // Một lần gọi writer cho lệnh `item`. Không đi theo chuyển hướng (khóa sân không được gửi tới host khác); đọc hết
  // body trong cùng thời hạn, đọc dở (mất mạng giữa chừng) thì gửi lại.
  private async deliver(item: OutboxItem): Promise<SendOutcome> {
    const request = outboxRequest(item, this.writerUrl);
    let response: Response;
    let body: WriterReply | undefined;
    try {
      response = await fetch(request.url, {
        method: request.method,
        headers: {
          'content-type': 'application/json',
          [VENUE_KEY_HEADER]: this.venueKey,
        },
        body: JSON.stringify(item.body),
        redirect: 'manual',
        signal: AbortSignal.timeout(OUTBOX_REQUEST_TIMEOUT_MS),
      });
      body = parseWriterReply(await response.text());
    } catch (error) {
      return { kind: 'retry', reason: (error as Error).name };
    }
    return classifyResponse(item, response.status, body);
  }

  private scheduleRetry(reason: string) {
    if (this.destroyed) return;
    const delay = retryDelay(this.failures++);
    this.logger.warn(`Chưa gửi được (${reason}), gửi lại sau ${delay} ms`);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      this.kick();
    }, delay);
  }
}

/** Kết quả một lần gửi: đã gửi, gửi lại sau, bỏ lệnh kèm cảnh báo, hoặc dừng hàng kèm lý do cho bàn. */
export type SendOutcome =
  | { kind: 'sent' }
  | { kind: 'retry'; reason: string }
  | { kind: 'skip'; warning: string }
  | { kind: 'stop'; message: string };

// ```json
// {"openId":"next-285-...","winCorner":"RED","resultType":"TKO","finishRound":2,
//  "finishTime":"00:28","description":null,"match":{"eventId":...,"bout":...,"red":{...},"blue":{...}}}
// ```

// Đường writer của từng loại lệnh (controller `venue` của apps/scoring); bỏ dấu / cuối WRITER_URL.
export function outboxRequest(
  item: OutboxItem,
  writerUrl: string,
): { method: 'POST' | 'PUT'; url: string } {
  const base = `${writerUrl.replace(/\/+$/, '')}/matches/${item.matchId}`;
  switch (item.kind) {
    case 'open':
      return { method: 'POST', url: `${base}/open` };
    case 'round':
      return { method: 'PUT', url: `${base}/rounds/${item.round}` };
    case 'finish':
      return { method: 'POST', url: `${base}/finish` };
    case 'abort':
      return { method: 'POST', url: `${base}/abort` };
  }
}

/** Body JSON writer trả: xác nhận có `matchId`, lỗi có `code` (ServiceExceptionFilter). */
export type WriterReply = { matchId?: unknown; code?: unknown };

// Phân loại trả lời của writer (`body`: object JSON đã đọc, không phải thì undefined). 2xx chỉ tính là đã gửi khi là
// xác nhận của writer nhắc đúng trận (cả ba route trả `matchId`): trang HTML của proxy hay đích sai không làm mất lệnh.
// 408, 429 và 5xx là lỗi tạm (writer quá tải, competition chưa trả lời, RabbitMQ chưa xác nhận E1): gửi lại. 3xx là
// WRITER_URL sai. Lệnh rời trận bị 409 STALE_OPEN_ID: trên cloud trận đang thuộc lần mở khác (venue khác, hoặc lần mở
// này chưa lên cloud), hủy không có tác dụng và cũng không còn gì để gửi lại: bỏ lệnh kèm cảnh báo. 4xx khác là writer
// từ chối hẳn lệnh này (trận đã xong trên cloud, openId cũ, sai khóa…).
export function classifyResponse(
  item: OutboxItem,
  status: number,
  body: WriterReply | undefined,
): SendOutcome {
  const code = typeof body?.code === 'string' ? body.code : null;
  const name = describeItem(item);
  if (status >= 200 && status < 300)
    return Number(body?.matchId) === item.matchId
      ? { kind: 'sent' }
      : {
          kind: 'stop',
          message: `${name}: cloud trả ${status} nhưng không phải xác nhận của writer`,
        };
  if (status >= 500 || status === 408 || status === 429)
    return { kind: 'retry', reason: `HTTP ${status}${code ? ` ${code}` : ''}` };
  if (status >= 300 && status < 400)
    return {
      kind: 'stop',
      message: `${name} bị chuyển hướng (${status}), kiểm lại WRITER_URL`,
    };
  if (item.kind === 'abort' && status === 409 && code === 'STALE_OPEN_ID')
    return {
      kind: 'skip',
      warning: `Rời trận ${item.matchId} không có tác dụng: trên cloud trận đang do lần mở khác giữ`,
    };
  return {
    kind: 'stop',
    message: `${name} bị cloud từ chối (${status}${code ? ` ${code}` : ''})`,
  };
}

// Chờ trước lần gửi lại thứ `failures` (đếm từ 0): 1, 2, 4, 8 rồi 15 giây.
export function retryDelay(failures: number): number {
  return Math.min(OUTBOX_RETRY_BASE_MS * 2 ** failures, OUTBOX_RETRY_MAX_MS);
}

// Tên lệnh để ghi log và hiện trên bàn.
export function describeItem(item: OutboxItem): string {
  switch (item.kind) {
    case 'open':
      return `Lệnh mở trận ${item.matchId}`;
    case 'round':
      return `Phiếu hiệp ${item.round} trận ${item.matchId}`;
    case 'finish':
      return `Kết quả trận ${item.matchId}`;
    case 'abort':
      return `Lệnh rời trận ${item.matchId}`;
  }
}

// Body writer là object JSON thì trả nó, còn lại (HTML, rỗng, JSON không phải object) là undefined.
function parseWriterReply(text: string): WriterReply | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null
      ? (value as WriterReply)
      : undefined;
  } catch {
    return undefined;
  }
}
