import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import {
  CURRENT_MATCH_KEY,
  matchStateKey,
  OUTBOX_ERROR_KEY,
  OUTBOX_KEY,
} from '../../common/constants';
import { findPackageMatch } from '../day-package/day-package.mapper';
import { DayPackageStore } from '../day-package/day-package.store';
import {
  blankLiveState,
  canOpen,
  type ILiveSnapshot,
  openCommand,
  type OutboxItem,
} from './live-state';

// Tình trạng hàng lệnh chờ lên cloud, bàn trọng tài chính hiện thành badge.
export interface IOutboxStatus {
  pending: number;
  error: string | null;
}

// Sự kiện `state` socket phát cho mọi tab: snapshot trận đang chấm (null nếu chưa mở), giờ server, tình trạng outbox.
export interface IStateEvent {
  state: ILiveSnapshot | null;
  serverNow: number;
  outbox: IOutboxStatus;
}

// Trận đang chấm trên laptop: mở trận, đọc snapshot, đọc outbox. Một process duy nhất nên lệnh ghi xếp hàng tuần tự
// bằng một promise trong RAM: bấm "Vào chấm" hai lần liền không tạo hai lệnh open.
@Injectable()
export class LiveService {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    private readonly dayPackageStore: DayPackageStore,
  ) {}

  // Mở trận :id. Đang chấm đúng trận này → trả snapshot cũ, không thêm lệnh. Đang chấm trận khác → 409
  // ANOTHER_MATCH_OPEN. Trận không có trong gói → 404; đã đấu, BYE hoặc chưa đủ hai góc → 409 MATCH_NOT_OPENABLE.
  open(matchId: number, openId: string): Promise<ILiveSnapshot> {
    return this.serial(async () => {
      const dayPackage = await this.dayPackageStore.get();
      const match = dayPackage && findPackageMatch(dayPackage, matchId);
      if (!match) throw new NotFoundException('MATCH_NOT_IN_DAY_PACKAGE');

      const currentId = await this.dayPackageStore.currentMatchId();
      if (currentId === matchId) {
        const existing = await this.snapshot(matchId);
        if (existing) return existing;
      } else if (currentId !== null) {
        throw new ConflictException('ANOTHER_MATCH_OPEN');
      }
      if (!canOpen(match)) throw new ConflictException('MATCH_NOT_OPENABLE');

      const state = blankLiveState(match, new Date());
      const command = openCommand(dayPackage, match, openId);
      // Một transaction: venue chết giữa chừng thì không có trận mở mà thiếu lệnh open, hay ngược lại.
      await this.redis
        .multi()
        .set(matchStateKey(matchId), JSON.stringify(state))
        .set(CURRENT_MATCH_KEY, String(matchId))
        .rPush(OUTBOX_KEY, JSON.stringify(command))
        .exec();
      return state;
    });
  }

  // Sự kiện `state` hiện tại để phát cho tab.
  async stateEvent(): Promise<IStateEvent> {
    const currentId = await this.dayPackageStore.currentMatchId();
    const [state, outbox] = await Promise.all([
      currentId === null ? null : this.snapshot(currentId),
      this.outboxStatus(),
    ]);
    return { state, serverNow: Date.now(), outbox };
  }

  async outboxStatus(): Promise<IOutboxStatus> {
    const [pending, error] = await Promise.all([
      this.redis.lLen(OUTBOX_KEY),
      this.redis.get(OUTBOX_ERROR_KEY),
    ]);
    return { pending, error };
  }

  // Các lệnh đang chờ, đầu hàng trước (xem bằng GET /outbox).
  async outboxItems(): Promise<OutboxItem[]> {
    const items = await this.redis.lRange(OUTBOX_KEY, 0, -1);
    return items.map((item) => JSON.parse(item) as OutboxItem);
  }

  private async snapshot(matchId: number): Promise<ILiveSnapshot | null> {
    const stored = await this.redis.get(matchStateKey(matchId));
    // Chỉ LiveService ghi khóa này, luôn bằng JSON.stringify của ILiveSnapshot.
    return stored === null ? null : (JSON.parse(stored) as ILiveSnapshot);
  }

  // Chạy task sau khi task trước xong (dù task trước lỗi); lỗi của task này vẫn trả về cho người gọi.
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task);
    this.tail = run.catch(() => undefined);
    return run;
  }
}
