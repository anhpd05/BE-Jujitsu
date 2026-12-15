import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import type { IDayPackage } from '@org/messaging/scoring-competition.contract';
import {
  ENDED_MATCHES_KEY,
  EVENT_PACKAGE_KEY,
  EVENT_PULL_DEADLINE_MS,
  matchDetailKey,
  SEATS_CARRY_KEY,
  SLOT_MATCH_KEY,
  VENUE_KEY_HEADER,
} from '../../common/constants';
import { findDayOfMatch, markEnded } from './day-package.mapper';
import type { IEventPackage } from './event-package.types';

// Giữ lịch một giải (mọi ngày đã công bố) trong Redis, đọc lại khi FE hỏi. Hai nguồn: file một ngày của laptop (ghép
// vào lúc khởi động), hoặc bàn bấm "Tải lịch" (`pullEvent` rồi `addSave` trong hàng ghi của MatchesService).
@Injectable()
export class DayPackageStore implements OnModuleInit {
  private readonly logger = new Logger(DayPackageStore.name);

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly config: ConfigService,
  ) {}

  // Nest gọi một lần lúc khởi động, trước khi nhận request.
  async onModuleInit() {
    const filePath = this.config.get<string>('DAY_PACKAGE_FILE');
    if (filePath) return this.loadDayPackageFile(filePath);
    const stored = await this.readStored();
    this.logger.log(
      stored
        ? `Đang giữ lịch giải ${stored.event_id} (${stored.days.length} ngày)`
        : 'Chưa có lịch: bàn chọn giải ở màn Chọn sàn rồi bấm "Tải lịch"',
    );
  }

  // Đọc file gói một ngày rồi ghép vào lịch đang giữ. Không có file → cảnh báo, vẫn khởi động (chỉ giữ lịch cũ trong
  // Redis nếu đúng EVENT_ID); file hỏng hoặc là gói của giải khác → ném lỗi, app dừng. Ngày nào cũng nhận: chấm ngày
  // nào thì pull ngày đó.
  async loadDayPackageFile(filePath: string): Promise<void> {
    // Đường dẫn tương đối tính từ thư mục chạy lệnh; `nx serve` chạy ở gốc BE-Jujitsu.
    const fullPath = resolve(filePath);
    const eventId = this.config.getOrThrow<number>('EVENT_ID');

    // Bước 1: đọc file. Chưa kéo gói thì chỉ báo cách kéo, màn chọn sàn trả danh sách rỗng.
    let fileText: string;
    try {
      fileText = await readFile(fullPath, 'utf8');
    } catch (err) {
      // Chỉ bỏ qua lỗi file không tồn tại (ENOENT); lỗi khác (không có quyền, là thư mục) vẫn ném. Kiểm theo `code`,
      // không dùng instanceof Error: lỗi fs có thể đến từ realm khác (Jest chạy test trong VM riêng).
      const fileMissing =
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        err.code === 'ENOENT';
      if (!fileMissing) throw err;
      this.logger.warn(
        `Chưa có file gói ngày ${fullPath}. Kéo bằng: node scripts/scoring-venue-local.mjs pull ${eventId} <ngày>`,
      );
      await this.dropCacheOfOtherEvent(eventId);
      return;
    }

    // Bước 2: kiểm sơ bộ; gói của giải khác thì dừng app, vì chấm nhầm giải nguy hiểm hơn không chấm được.
    const dayPackage = parseDayPackage(
      fileText,
      `file ${fullPath}`,
      '. Kéo lại bằng scripts/scoring-venue-local.mjs pull',
    );
    if (dayPackage.event_id !== eventId)
      throw new Error(
        `File ${fullPath} là gói của giải ${dayPackage.event_id}, khác EVENT_ID=${eventId} trong env`,
      );

    // Bước 3: cùng giải thì ghép ngày của file vào lịch đang giữ, để khởi động lại không làm mất ngày bàn đã tải bằng
    // "Tải lịch"; giải khác thì lịch mới chỉ có ngày của file. Lịch mới làm mất trận đang chấm dở (giải khác, hoặc ngày
    // trong file không còn trận đó) → giữ nguyên Redis, vì ghi kết quả trận đó cần lịch có nó.
    const stored = await this.readStored();
    const sameEvent = stored !== null && stored.event_id === eventId;
    const next = sameEvent
      ? {
          ...stored,
          days: [
            ...stored.days.filter((day) => day.day !== dayPackage.day),
            dayPackage,
          ].sort((a, b) => a.day - b.day),
        }
      : toEventPackage(dayPackage);
    if (stored && (await this.liveMatchOutside(next))) {
      this.logger.warn(
        `Bỏ qua file ${fullPath}: đang chấm dở một trận không có trong lịch mới. Ghi kết quả hoặc bấm LEAVE MAT rồi khởi động lại.`,
      );
      return;
    }
    if (sameEvent || !stored) return this.save(next);
    // Đổi sang giải khác: bỏ con trỏ sàn (trận đã có kết quả của giải cũ) và ghế chờ (judgeId của giải cũ) cùng lần
    // ghi, như khi bàn đổi giải.
    await this.redis
      .multi()
      .set(EVENT_PACKAGE_KEY, JSON.stringify(next))
      .del(SLOT_MATCH_KEY)
      .del(SEATS_CARRY_KEY)
      .exec();
    this.logSaved(next);
  }

  // Kéo lịch mọi ngày có trận của giải, CHƯA ghi Redis (MatchesService ghi sau khi kiểm được phép đổi giải). Ngày lấy
  // từ lịch công khai (giải ẩn → 404 EVENT_NOT_FOUND), rồi gói từng ngày từ writer cùng lúc. Ngày writer báo
  // DAY_NOT_FOUND / DAY_NOT_PUBLISHED thì bỏ qua. Cả lần kéo dùng một hạn EVENT_PULL_DEADLINE_MS.
  async pullEvent(eventId: number): Promise<IEventPackage> {
    const signal = AbortSignal.timeout(EVENT_PULL_DEADLINE_MS);
    const dayNumbers = await this.publishedDays(eventId, signal);
    const replies = await Promise.all(
      dayNumbers.map((day) => this.fetchDay(eventId, day, signal)),
    );
    const days = replies.filter(
      (reply): reply is IDayPackage => typeof reply !== 'string',
    );
    if (days.length === 0)
      throw new ConflictException('EVENT_HAS_NO_PUBLISHED_DAY');
    return toEventPackage(days[0], days);
  }

  // Ghi đè lịch giải (laptop: lúc khởi động). Đổi giải qua MatchesService dùng addSave trong cùng MULTI.
  async save(eventPackage: IEventPackage): Promise<void> {
    await this.redis.set(EVENT_PACKAGE_KEY, JSON.stringify(eventPackage));
    this.logSaved(eventPackage);
  }

  // Thêm lệnh ghi lịch vào MULTI của người gọi (đổi giải: ghi lịch, bỏ con trỏ sàn, bỏ ghế chờ cùng một lần).
  addSave(
    tx: { set(key: string, value: string): unknown },
    eventPackage: IEventPackage,
  ): void {
    tx.set(EVENT_PACKAGE_KEY, JSON.stringify(eventPackage));
  }

  // Log tóm tắt lịch vừa ghi: số ngày, tổng số trận.
  logSaved(eventPackage: IEventPackage): void {
    const matchCount = eventPackage.days.reduce(
      (sum, day) =>
        sum + day.slots.reduce((n, slot) => n + slot.matches.length, 0),
      0,
    );
    this.logger.log(
      `Đã nạp lịch giải ${eventPackage.event_id}: ${eventPackage.days.length} ngày, ${matchCount} trận`,
    );
  }

  // Lịch đang giữ, trận đã ghi kết quả trên venue mang status FINISHED; chưa có → null.
  async get(): Promise<IEventPackage | null> {
    const [stored, ended] = await Promise.all([
      this.readStored(),
      this.redis.sMembers(ENDED_MATCHES_KEY),
    ]);
    if (stored === null) return null;
    const endedIds = new Set(ended.map(Number));
    return {
      ...stored,
      days: stored.days.map((day) => markEnded(day, endedIds)),
    };
  }

  // Gói ngày chứa trận; không có lịch hoặc không có trận → null.
  async dayOf(matchId: number): Promise<IDayPackage | null> {
    const eventPackage = await this.get();
    return eventPackage && findDayOfMatch(eventPackage, matchId);
  }

  // Gói của ngày `day` nếu lịch đang giữ là giải `eventId`; khác giải, không có ngày → null.
  async day(eventId: number, day: number): Promise<IDayPackage | null> {
    const eventPackage = await this.get();
    if (!eventPackage || eventPackage.event_id !== eventId) return null;
    return eventPackage.days.find((item) => item.day === day) ?? null;
  }

  // Id giải đang giữ (sinh judgeId); chưa có lịch → null.
  async eventId(): Promise<number | null> {
    return (await this.readStored())?.event_id ?? null;
  }

  // Id trận venue đang chấm (con trỏ do MatchesService ghi khi mở trận), chưa mở trận nào thì null.
  async currentMatchId(): Promise<number | null> {
    const stored = await this.redis.get(SLOT_MATCH_KEY);
    return stored === null ? null : Number(stored);
  }

  // Lịch đang lưu, nguyên văn (chưa đánh dấu trận đã xong); chưa có → null.
  private async readStored(): Promise<IEventPackage | null> {
    const storedText = await this.redis.get(EVENT_PACKAGE_KEY);
    // Chỉ chính store ghi khóa này, luôn là IEventPackage.
    return storedText === null
      ? null
      : (JSON.parse(storedText) as IEventPackage);
  }

  // Id trận đang chấm dở (con trỏ sàn trỏ tới trận LIVE); không có → null.
  private async liveMatchId(): Promise<number | null> {
    const currentId = await this.currentMatchId();
    if (currentId === null) return null;
    const status = await this.redis.hGet(matchDetailKey(currentId), 'status');
    return status === 'LIVE' ? currentId : null;
  }

  // Có trận đang chấm dở mà lịch `eventPackage` không có.
  private async liveMatchOutside(
    eventPackage: IEventPackage,
  ): Promise<boolean> {
    const liveId = await this.liveMatchId();
    return liveId !== null && findDayOfMatch(eventPackage, liveId) === null;
  }

  // Không có file mà Redis còn lịch của giải khác (lần chạy trước) thì xóa cùng con trỏ sàn và ghế chờ, để FE không thấy
  // trận của giải khác. Đang chấm dở một trận của giải đó thì giữ nguyên, để ghi được kết quả hoặc bấm LEAVE MAT.
  private async dropCacheOfOtherEvent(eventId: number) {
    const stored = await this.readStored();
    if (!stored || stored.event_id === eventId) return;
    if ((await this.liveMatchId()) !== null) {
      this.logger.warn(
        `Giữ lịch giải ${stored.event_id} (khác EVENT_ID) vì đang chấm dở một trận của giải đó`,
      );
      return;
    }
    await this.redis
      .multi()
      .del(EVENT_PACKAGE_KEY)
      .del(SLOT_MATCH_KEY)
      .del(SEATS_CARRY_KEY)
      .exec();
    this.logger.warn(
      `Đã bỏ lịch cũ của giải ${stored.event_id} trong Redis vì khác EVENT_ID`,
    );
  }

  // Các ngày có ít nhất một trận trong lịch công khai, tăng dần. Giải ẩn / không có → 404 EVENT_NOT_FOUND; chưa công
  // bố → 409 EVENT_HAS_NO_PUBLISHED_DAY; mất mạng, quá hạn, lỗi khác → 503 SCHEDULE_UNREACHABLE.
  private async publishedDays(
    eventId: number,
    signal: AbortSignal,
  ): Promise<number[]> {
    const baseUrl = this.config
      .getOrThrow<string>('COMPETITION_PUBLIC_URL')
      .replace(/\/+$/, '');
    const reply = await this.request(
      `${baseUrl}/events/${eventId}/schedule`,
      {},
      signal,
    );
    if (reply.status === 404) throw new NotFoundException('EVENT_NOT_FOUND');
    const body = reply.status === 200 ? parseJson(reply.text) : undefined;
    if (!isPublicSchedule(body)) {
      this.logger.warn(
        `Lịch công khai giải ${eventId} trả HTTP ${reply.status}`,
      );
      throw new ServiceUnavailableException('SCHEDULE_UNREACHABLE');
    }
    if (body.not_published)
      throw new ConflictException('EVENT_HAS_NO_PUBLISHED_DAY');
    return body.days
      .filter((day) => day.slots.some((slot) => slot.matches.length > 0))
      .map((day) => day.day)
      .sort((a, b) => a - b);
  }

  // Gói một ngày từ writer; DAY_NOT_FOUND / DAY_NOT_PUBLISHED trả về mã để bỏ qua ngày đó. Writer báo EVENT_NOT_FOUND
  // → 404 cùng mã; mọi trả lời khác (401 sai khóa, 408, 429, 5xx, body sai) → 503 SCHEDULE_UNREACHABLE và ghi log mã.
  private async fetchDay(
    eventId: number,
    day: number,
    signal: AbortSignal,
  ): Promise<IDayPackage | 'DAY_NOT_FOUND' | 'DAY_NOT_PUBLISHED'> {
    const writerUrl = this.config
      .getOrThrow<string>('WRITER_URL')
      .replace(/\/+$/, '');
    const reply = await this.request(
      `${writerUrl}/day-package?eventId=${eventId}&day=${day}`,
      { [VENUE_KEY_HEADER]: this.config.getOrThrow<string>('VENUE_API_KEY') },
      signal,
    );
    if (reply.status === 200) {
      const dayPackage = parseJson(reply.text);
      if (
        hasDayPackageShape(dayPackage) &&
        dayPackage.event_id === eventId &&
        dayPackage.day === day
      )
        return dayPackage;
    }
    const code = errorCode(reply.text);
    if (code === 'DAY_NOT_FOUND' || code === 'DAY_NOT_PUBLISHED') return code;
    if (code === 'EVENT_NOT_FOUND')
      throw new NotFoundException('EVENT_NOT_FOUND');
    this.logger.warn(
      `Writer trả HTTP ${reply.status} (code=${code}) khi kéo giải ${eventId} ngày ${day}`,
    );
    throw new ServiceUnavailableException('SCHEDULE_UNREACHABLE');
  }

  // GET kèm header; mất mạng hoặc quá hạn `signal` → 503 SCHEDULE_UNREACHABLE (chỉ log tên lỗi, không log URL kèm khóa).
  private async request(
    url: string,
    headers: Record<string, string>,
    signal: AbortSignal,
  ): Promise<{ status: number; text: string }> {
    try {
      // redirect 'error': không chuyển tiếp khóa sân tới host khác.
      const response = await fetch(url, {
        headers,
        redirect: 'error',
        signal,
      });
      return { status: response.status, text: await response.text() };
    } catch (err) {
      this.logger.warn(
        `Không gọi được ${new URL(url).pathname}: ${(err as Error).name}`,
      );
      throw new ServiceUnavailableException('SCHEDULE_UNREACHABLE');
    }
  }
}

// Gói ngày thành lịch giải: `first` cho tên giải, mốc công bố; `days` là các ngày (mặc định chỉ `first`).
function toEventPackage(
  first: IDayPackage,
  days: IDayPackage[] = [first],
): IEventPackage {
  return {
    event_id: first.event_id,
    event_name: first.event_name,
    published_at: first.published_at,
    days,
  };
}

// Parse gói ngày và kiểm sơ bộ có event_id, day (số nguyên), slots (mảng); sai thì ném lỗi nêu nguồn (`source`: file)
// kèm cách sửa (`hint`).
function parseDayPackage(text: string, source: string, hint = ''): IDayPackage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(
      `Gói ngày từ ${source} không phải JSON hợp lệ (${err instanceof Error ? err.message : String(err)})${hint}`,
    );
  }
  if (!hasDayPackageShape(parsed)) {
    throw new Error(
      `Gói ngày từ ${source} thiếu event_id, day hoặc slots${hint}`,
    );
  }
  return parsed;
}

// JSON.parse không ném: body không phải JSON → undefined.
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// Mã lỗi writer trả trong body (VENUE_KEY_INVALID, DAY_NOT_PUBLISHED…); body không phải JSON có `code` thì '-'.
function errorCode(text: string): string {
  const body = parseJson(text);
  if (typeof body === 'object' && body !== null && 'code' in body)
    return String(body.code);
  return '-';
}

// Đủ phần venue đọc từ lịch công khai: not_published, days[].day, days[].slots[].matches[].
function isPublicSchedule(value: unknown): value is {
  not_published: boolean;
  days: { day: number; slots: { matches: unknown[] }[] }[];
} {
  if (typeof value !== 'object' || value === null || !('days' in value))
    return false;
  const { days } = value;
  return (
    Array.isArray(days) &&
    days.every(
      (day) =>
        Number.isInteger(day?.day) &&
        Array.isArray(day?.slots) &&
        day.slots.every((slot: { matches?: unknown }) =>
          Array.isArray(slot?.matches),
        ),
    )
  );
}

// Kiểm sơ bộ hình dạng gói ngày: đủ để biết file đúng loại, không kiểm từng trận. Chỉ kiểm phần lồng nhau venue đọc:
// mỗi sàn là object có `matches` là mảng (nếu không, ghi Redis xong mới lỗi khi tóm tắt log).
function hasDayPackageShape(value: unknown): value is IDayPackage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'event_id' in value &&
    Number.isInteger(value.event_id) &&
    'day' in value &&
    Number.isInteger(value.day) &&
    'slots' in value &&
    Array.isArray(value.slots) &&
    value.slots.every(
      (slot: unknown) =>
        typeof slot === 'object' &&
        slot !== null &&
        'matches' in slot &&
        Array.isArray(slot.matches),
    )
  );
}
