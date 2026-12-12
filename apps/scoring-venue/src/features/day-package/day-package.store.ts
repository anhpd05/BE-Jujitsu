import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import type { IDayPackage } from '@org/messaging/scoring-competition.contract';
import {
  DAY_PACKAGE_KEY,
  DAY_PACKAGE_PULL_TIMEOUT_MS,
  ENDED_MATCHES_KEY,
  SLOT_MATCH_KEY,
  VENUE_KEY_HEADER,
} from '../../common/constants';
import { markEnded } from './day-package.mapper';

// Giữ gói ngày trong Redis, đọc lại khi FE hỏi. Nạp lúc khởi động theo một trong hai nguồn:
// - laptop sân (DAY_PACKAGE_FILE): đọc file do `node scripts/scoring-venue-local.mjs pull` kéo về lúc còn Internet;
// - venue trên VPS (EVENT_DAY): gọi writer kéo gói của EVENT_ID, EVENT_DAY.
@Injectable()
export class DayPackageStore implements OnModuleInit {
  private readonly logger = new Logger(DayPackageStore.name);

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly config: ConfigService,
  ) {}

  // Nest gọi một lần lúc khởi động, trước khi nhận request.
  async onModuleInit() {
    const day = this.config.get<number>('EVENT_DAY');
    if (day === undefined) await this.loadDayPackageFile();
    else await this.pullFromWriter(day);
  }

  // Kéo gói ngày từ writer (kênh V) rồi ghi đè vào Redis. Writer không trả được gói đúng giải, đúng ngày thì ném lỗi,
  // app dừng: Docker khởi động lại, log nêu lý do (sai EVENT_ID/EVENT_DAY, ngày chưa công bố, writer chưa lên).
  async pullFromWriter(day: number): Promise<void> {
    const eventId = this.config.getOrThrow<number>('EVENT_ID');
    const writerUrl = this.config
      .getOrThrow<string>('WRITER_URL')
      .replace(/\/+$/, '');
    const response = await fetch(
      `${writerUrl}/day-package?eventId=${eventId}&day=${day}`,
      {
        headers: {
          [VENUE_KEY_HEADER]: this.config.getOrThrow<string>('VENUE_API_KEY'),
        },
        redirect: 'error', // không chuyển tiếp khóa sân tới host khác
        signal: AbortSignal.timeout(DAY_PACKAGE_PULL_TIMEOUT_MS),
      },
    );
    const text = await response.text();
    if (response.status !== 200)
      throw new Error(
        `Writer trả HTTP ${response.status} khi kéo gói ngày giải ${eventId} ngày ${day} (code=${errorCode(text)})`,
      );
    const dayPackage = parseDayPackage(text, 'writer');
    if (dayPackage.event_id !== eventId || dayPackage.day !== day)
      throw new Error(
        `Writer trả gói giải ${dayPackage.event_id} ngày ${dayPackage.day}, khác EVENT_ID=${eventId} EVENT_DAY=${day}`,
      );
    await this.save(dayPackage);
  }

  // Đọc file gói ngày rồi ghi đè vào Redis. Không có file → cảnh báo, vẫn khởi động (chỉ giữ gói cũ trong Redis nếu
  // đúng EVENT_ID); file hỏng hoặc là gói của giải khác → ném lỗi, app dừng. Ngày nào cũng nhận: chấm ngày nào thì
  // pull ngày đó.
  async loadDayPackageFile(): Promise<void> {
    // Đường dẫn tương đối tính từ thư mục chạy lệnh; `nx serve` chạy ở gốc BE-Jujitsu.
    const filePath = resolve(
      this.config.getOrThrow<string>('DAY_PACKAGE_FILE'),
    );
    const eventId = this.config.getOrThrow<number>('EVENT_ID');

    // Bước 1: đọc file. Chưa kéo gói thì chỉ báo cách kéo, màn chọn sàn trả danh sách rỗng.
    let fileText: string;
    try {
      fileText = await readFile(filePath, 'utf8');
    } catch (err) {
      // Chỉ bỏ qua lỗi file không tồn tại (ENOENT); lỗi khác (không có quyền, là thư mục) vẫn ném.
      const fileMissing =
        err instanceof Error && 'code' in err && err.code === 'ENOENT';
      if (!fileMissing) throw err;
      this.logger.warn(
        `Chưa có file gói ngày ${filePath}. Kéo bằng: node scripts/scoring-venue-local.mjs pull ${eventId} <ngày>`,
      );
      await this.dropCacheOfOtherEvent(eventId);
      return;
    }

    // Bước 2: kiểm sơ bộ; gói của giải khác thì dừng app, vì chấm nhầm giải nguy hiểm hơn không chấm được.
    const dayPackage = parseDayPackage(
      fileText,
      `file ${filePath}`,
      '. Kéo lại bằng scripts/scoring-venue-local.mjs pull',
    );
    if (dayPackage.event_id !== eventId)
      throw new Error(
        `File ${filePath} là gói của giải ${dayPackage.event_id}, khác EVENT_ID=${eventId} trong env`,
      );

    // Bước 3: ghi vào Redis.
    await this.save(dayPackage);
  }

  // Ghi nguyên gói (đã bỏ khoảng trắng) vào Redis và log tóm tắt.
  private async save(dayPackage: IDayPackage) {
    await this.redis.set(DAY_PACKAGE_KEY, JSON.stringify(dayPackage));
    const matchCount = dayPackage.slots.reduce(
      (sum, slot) => sum + slot.matches.length,
      0,
    );
    this.logger.log(
      `Đã nạp gói ngày giải ${dayPackage.event_id} ngày ${dayPackage.day}: ${dayPackage.slots.length} sàn, ${matchCount} trận`,
    );
  }

  // Không có file mà Redis còn gói của giải khác (lần chạy trước) thì xóa, để FE không thấy trận của giải khác.
  private async dropCacheOfOtherEvent(eventId: number) {
    const cached = await this.get();
    if (!cached || cached.event_id === eventId) return;
    await this.redis.del(DAY_PACKAGE_KEY);
    this.logger.warn(
      `Đã bỏ gói ngày cũ của giải ${cached.event_id} trong Redis vì khác EVENT_ID`,
    );
  }

  // Gói ngày đang giữ, trận đã ghi kết quả trên laptop mang status FINISHED; chưa nạp lần nào thì null.
  async get(): Promise<IDayPackage | null> {
    const [storedText, ended] = await Promise.all([
      this.redis.get(DAY_PACKAGE_KEY),
      this.redis.sMembers(ENDED_MATCHES_KEY),
    ]);
    if (storedText === null) return null;
    // Chỉ chính store ghi khóa này, sau khi đã kiểm hình dạng ở parseDayPackage.
    return markEnded(JSON.parse(storedText), new Set(ended.map(Number)));
  }

  // Id trận laptop đang chấm (con trỏ do MatchesService ghi khi mở trận), chưa mở trận nào thì null.
  async currentMatchId(): Promise<number | null> {
    const stored = await this.redis.get(SLOT_MATCH_KEY);
    return stored === null ? null : Number(stored);
  }
}

// Parse gói ngày và kiểm sơ bộ có event_id, day (số nguyên), slots (mảng); sai thì ném lỗi nêu nguồn (`source`: file
// hay writer) kèm cách sửa (`hint`).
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

// Mã lỗi writer trả trong body (VENUE_KEY_INVALID, DAY_NOT_PUBLISHED…); body không phải JSON có `code` thì '-'.
function errorCode(text: string): string {
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === 'object' && body !== null && 'code' in body)
      return String(body.code);
  } catch {
    // body không phải JSON (trang lỗi của proxy)
  }
  return '-';
}

// Kiểm sơ bộ hình dạng gói ngày: đủ để biết file đúng loại, không kiểm từng trận.
function hasDayPackageShape(value: unknown): value is IDayPackage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'event_id' in value &&
    Number.isInteger(value.event_id) &&
    'day' in value &&
    Number.isInteger(value.day) &&
    'slots' in value &&
    Array.isArray(value.slots)
  );
}
