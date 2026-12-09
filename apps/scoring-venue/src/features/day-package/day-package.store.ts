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
  ENDED_MATCHES_KEY,
  SLOT_MATCH_KEY,
} from '../../common/constants';
import { markEnded } from './day-package.mapper';

// Giữ gói ngày của laptop sân trong Redis: nạp từ file DAY_PACKAGE_FILE lúc khởi động, đọc lại khi FE hỏi.
// Không gọi mạng: file do `node scripts/scoring-venue-local.mjs pull` kéo về lúc còn Internet.
@Injectable()
export class DayPackageStore implements OnModuleInit {
  private readonly logger = new Logger(DayPackageStore.name);

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly config: ConfigService,
  ) {}

  // Nest gọi một lần lúc khởi động, trước khi nhận request.
  async onModuleInit() {
    await this.loadDayPackageFile();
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
    const dayPackage = parseDayPackageFile(fileText, filePath);
    if (dayPackage.event_id !== eventId)
      throw new Error(
        `File ${filePath} là gói của giải ${dayPackage.event_id}, khác EVENT_ID=${eventId} trong env`,
      );

    // Bước 3: ghi nguyên gói (đã bỏ khoảng trắng) vào Redis.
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
    // Chỉ chính store ghi khóa này, sau khi đã kiểm hình dạng ở loadDayPackageFile.
    return markEnded(JSON.parse(storedText), new Set(ended.map(Number)));
  }

  // Id trận laptop đang chấm (con trỏ do MatchesService ghi khi mở trận), chưa mở trận nào thì null.
  async currentMatchId(): Promise<number | null> {
    const stored = await this.redis.get(SLOT_MATCH_KEY);
    return stored === null ? null : Number(stored);
  }
}

// Parse nội dung file gói ngày và kiểm sơ bộ có event_id, day (số nguyên), slots (mảng); sai thì ném lỗi nói rõ file nào.
function parseDayPackageFile(fileText: string, filePath: string): IDayPackage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fileText);
  } catch (err) {
    throw new Error(
      `File gói ngày ${filePath} không phải JSON hợp lệ (${err instanceof Error ? err.message : String(err)}). Kéo lại bằng scripts/scoring-venue-local.mjs pull`,
    );
  }
  if (!hasDayPackageShape(parsed)) {
    throw new Error(
      `File gói ngày ${filePath} thiếu event_id, day hoặc slots. Kéo lại bằng scripts/scoring-venue-local.mjs pull`,
    );
  }
  return parsed;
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
