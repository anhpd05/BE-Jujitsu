import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  REDIS_CLIENT,
  type RedisClient,
} from '@org/configuration/redis.module';
import { DataSource, type EntityManager, In, Repository } from 'typeorm';
import {
  MISSION_PROGRESS_LIMIT,
  MISSION_PROGRESS_WINDOW_SECONDS,
  REDIS_KEYS,
  STREAK_REWARDS,
  VN_UTC_OFFSET_MS,
  WALLET_RECENT_LIMIT,
} from '../../common/constants';
import { CoinTransaction } from './entities/coin-transaction.entity';
import { LoginStreak } from './entities/login-streak.entity';
import { Mission } from './entities/mission.entity';
import { UserMission } from './entities/user-mission.entity';
import type {
  IMyMission,
  IStreakState,
  MissionPeriod,
  UserMissionStatus,
} from './types/missions.types';

const DAY_MS = 24 * 60 * 60 * 1000;

// Nhiệm vụ, Xu, chuỗi đăng nhập của fan đang đăng nhập. Cộng Xu luôn trong transaction + khóa dòng, và sổ Xu có unique
// (user, reason, ref) nên hai request nhận thưởng cùng lúc chỉ một cái thành công.
@Injectable()
export class MyMissionsService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(REDIS_CLIENT) private readonly redis: RedisClient,
    @InjectRepository(Mission) private readonly missions: Repository<Mission>,
    @InjectRepository(UserMission)
    private readonly userMissions: Repository<UserMission>,
    @InjectRepository(CoinTransaction)
    private readonly coins: Repository<CoinTransaction>,
    @InjectRepository(LoginStreak)
    private readonly streaks: Repository<LoginStreak>,
  ) {}

  // Trả nhiệm vụ đang bật của kỳ kèm tiến độ. Lần đọc đầu tiên trong ngày cũng tính là "đăng nhập hôm nay" cho các
  // nhiệm vụ LOGIN (app luôn mở màn này sau khi đăng nhập; không gắn vào luồng đăng nhập để lỗi ở đây không chặn login).
  async listMyMissions(
    userId: string,
    period: MissionPeriod,
    now = new Date(),
  ): Promise<IMyMission[]> {
    await this.recordLogin(userId, now);
    const missions = await this.missions.find({
      where: { period, isActive: true },
      order: { displayOrder: 'ASC', id: 'ASC' },
    });
    const rows = await this.userMissions.find({
      where: { userId, periodKey: periodKey(period, now) },
    });
    const byMission = new Map(rows.map((row) => [row.missionId, row]));
    return missions.map((mission) => ({
      mission,
      progress: byMission.get(mission.id)?.progress ?? 0,
      status: byMission.get(mission.id)?.status ?? 'IN_PROGRESS',
    }));
  }

  // Cộng một lần cho nhiệm vụ `code` với `ref`; ref đã tính trong kỳ thì giữ nguyên. Nhiệm vụ SYSTEM → 400
  // MISSION_NOT_CLIENT_TRACKED; báo quá MISSION_PROGRESS_LIMIT lần/phút → 429 TOO_MANY_PROGRESS.
  async reportProgress(
    userId: string,
    code: string,
    ref: string,
    now = new Date(),
  ): Promise<IMyMission> {
    const mission = await this.findActiveMission(code);
    if (mission.tracking !== 'CLIENT') {
      throw new BadRequestException('MISSION_NOT_CLIENT_TRACKED');
    }
    await this.checkProgressRate(userId);
    return this.dataSource.transaction(async (manager) => {
      const row = await this.lockUserMission(manager, userId, mission, now);
      const next = applyProgress(row, mission.target, ref);
      if (next) await manager.update(UserMission, { id: row.id }, next);
      return {
        mission,
        progress: next?.progress ?? row.progress,
        status: next?.status ?? row.status,
      };
    });
  }

  // Nhận thưởng nhiệm vụ `code` của kỳ hiện tại, trả số Xu vừa nhận và số dư; chưa đủ hoặc đã nhận thì 409
  // MISSION_NOT_CLAIMABLE.
  async claimMission(
    userId: string,
    code: string,
    now = new Date(),
  ): Promise<{ reward: number; balance: number }> {
    const mission = await this.findActiveMission(code);
    const key = periodKey(mission.period, now);
    await this.dataSource.transaction(async (manager) => {
      const row = await this.lockUserMission(manager, userId, mission, now);
      if (row.status !== 'CLAIMABLE') {
        throw new ConflictException('MISSION_NOT_CLAIMABLE');
      }
      await manager.update(
        UserMission,
        { id: row.id },
        { status: 'CLAIMED', claimedAt: now },
      );
      await manager.insert(CoinTransaction, {
        userId,
        amount: mission.reward,
        reason: 'MISSION',
        ref: `${mission.code}:${key}`,
      });
    });
    return { reward: mission.reward, balance: await this.balance(userId) };
  }

  // Trả số dư Xu và các giao dịch gần nhất.
  async getWallet(userId: string) {
    const [balance, recent] = await Promise.all([
      this.balance(userId),
      this.coins.find({
        where: { userId },
        order: { createdAt: 'DESC', id: 'DESC' },
        take: WALLET_RECENT_LIMIT,
      }),
    ]);
    return { balance, recent };
  }

  // Tiến độ cả tuần VN: tổng = nhiệm vụ ngày đang bật × 7 + nhiệm vụ tuần đang bật; đã nhận = số dòng CLAIMED của fan
  // trong 7 ngày và tuần đó (chỉ tính nhiệm vụ còn bật).
  async getWeekSummary(
    userId: string,
    now = new Date(),
  ): Promise<{ done: number; total: number }> {
    const active = await this.missions.findBy({ isActive: true });
    const days = weekDayKeys(now);
    const dailyIds = active
      .filter((m) => m.period === 'DAILY')
      .map((m) => m.id);
    const weeklyIds = active
      .filter((m) => m.period === 'WEEKLY')
      .map((m) => m.id);
    const [daily, weekly] = await Promise.all([
      dailyIds.length
        ? this.userMissions.countBy({
            userId,
            status: 'CLAIMED',
            missionId: In(dailyIds),
            periodKey: In(days),
          })
        : 0,
      weeklyIds.length
        ? this.userMissions.countBy({
            userId,
            status: 'CLAIMED',
            missionId: In(weeklyIds),
            periodKey: weekKey(now),
          })
        : 0,
    ]);
    return {
      done: daily + weekly,
      total: dailyIds.length * days.length + weeklyIds.length,
    };
  }

  // Trả chuỗi đăng nhập đã tính theo hôm nay (giờ VN).
  async getStreak(userId: string, now = new Date()): Promise<IStreakState> {
    const row = await this.streaks.findOneBy({ userId });
    return streakState(
      row,
      dayKey(now),
      dayKey(new Date(now.getTime() - DAY_MS)),
    );
  }

  // Nhận thưởng chuỗi của hôm nay, trả số Xu vừa nhận và số ngày của chuỗi; đã nhận hôm nay thì 409
  // STREAK_ALREADY_CLAIMED.
  async claimStreak(
    userId: string,
    now = new Date(),
  ): Promise<{ reward: number; day: number }> {
    const today = dayKey(now);
    const yesterday = dayKey(new Date(now.getTime() - DAY_MS));
    return this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .insert()
        .into(LoginStreak)
        .values({ userId, day: 0, lastClaimedOn: null })
        .orIgnore()
        .execute();
      const row = await manager.findOneOrFail(LoginStreak, {
        where: { userId },
        lock: { mode: 'pessimistic_write' },
      });
      const state = streakState(row, today, yesterday);
      if (state.claimedToday) {
        throw new ConflictException('STREAK_ALREADY_CLAIMED');
      }
      const day = state.day + 1;
      const reward = STREAK_REWARDS[day - 1];
      await manager.update(
        LoginStreak,
        { id: row.id },
        { day, lastClaimedOn: today },
      );
      await manager.insert(CoinTransaction, {
        userId,
        amount: reward,
        reason: 'STREAK',
        ref: today,
      });
      return { reward, day };
    });
  }

  // Cộng một lần "đăng nhập hôm nay" cho mọi nhiệm vụ LOGIN đang bật (ref = ngày VN nên gọi nhiều lần vẫn chỉ tính một).
  private async recordLogin(userId: string, now: Date): Promise<void> {
    const missions = await this.missions.findBy({
      action: 'LOGIN',
      isActive: true,
    });
    for (const mission of missions) {
      await this.dataSource.transaction(async (manager) => {
        const row = await this.lockUserMission(manager, userId, mission, now);
        const next = applyProgress(row, mission.target, dayKey(now));
        if (next) await manager.update(UserMission, { id: row.id }, next);
      });
    }
  }

  // Nhiệm vụ đang bật theo mã; không có thì 404 MISSION_NOT_FOUND.
  private async findActiveMission(code: string): Promise<Mission> {
    const mission = await this.missions.findOneBy({ code, isActive: true });
    if (!mission) throw new NotFoundException('MISSION_NOT_FOUND');
    return mission;
  }

  // Dòng tiến độ của fan cho nhiệm vụ trong kỳ hiện tại, tạo nếu chưa có, rồi khóa (FOR UPDATE) tới hết transaction.
  private async lockUserMission(
    manager: EntityManager,
    userId: string,
    mission: Mission,
    now: Date,
  ): Promise<UserMission> {
    const key = periodKey(mission.period, now);
    // orIgnore: hai request cùng tạo dòng thì một cái bỏ qua nhờ unique, không lỗi.
    await manager
      .createQueryBuilder()
      .insert()
      .into(UserMission)
      .values({ userId, missionId: mission.id, periodKey: key })
      .orIgnore()
      .execute();
    return manager.findOneOrFail(UserMission, {
      where: { userId, missionId: mission.id, periodKey: key },
      lock: { mode: 'pessimistic_write' },
    });
  }

  // Đếm số lần báo tiến độ trong cửa sổ; quá giới hạn thì 429 TOO_MANY_PROGRESS.
  private async checkProgressRate(userId: string): Promise<void> {
    const key = REDIS_KEYS.missionProgress(userId);
    const [count] = await this.redis
      .multi()
      .incr(key)
      .expire(key, MISSION_PROGRESS_WINDOW_SECONDS, 'NX')
      .exec();
    if (Number(count) > MISSION_PROGRESS_LIMIT) {
      throw new HttpException(
        'TOO_MANY_PROGRESS',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  // Số dư Xu = tổng sổ.
  private async balance(userId: string): Promise<number> {
    const row = await this.coins
      .createQueryBuilder('coin')
      .select('COALESCE(SUM(coin.amount), 0)', 'sum')
      .where('coin.userId = :userId', { userId })
      .getRawOne<{ sum: string }>();
    return Number(row?.sum ?? 0);
  }
}

// Ngày VN "YYYY-MM-DD" của thời điểm `now`.
export function dayKey(now: Date): string {
  return new Date(now.getTime() + VN_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

// Tuần ISO theo giờ VN, dạng "2026-W50" (tuần bắt đầu thứ Hai; tuần 1 là tuần có thứ Năm đầu tiên của năm).
export function weekKey(now: Date): string {
  const vn = new Date(now.getTime() + VN_UTC_OFFSET_MS);
  const date = new Date(
    Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()),
  );
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((date.getTime() - yearStart) / DAY_MS + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

// 7 khóa ngày (thứ Hai → Chủ nhật, giờ VN) của tuần chứa `now`.
export function weekDayKeys(now: Date): string[] {
  const vn = new Date(now.getTime() + VN_UTC_OFFSET_MS);
  const weekday = vn.getUTCDay() || 7;
  const monday = Date.UTC(
    vn.getUTCFullYear(),
    vn.getUTCMonth(),
    vn.getUTCDate() - (weekday - 1),
  );
  return Array.from({ length: 7 }, (_, i) =>
    new Date(monday + i * DAY_MS).toISOString().slice(0, 10),
  );
}

// Khóa kỳ của nhiệm vụ.
export function periodKey(period: MissionPeriod, now: Date): string {
  return period === 'DAILY' ? dayKey(now) : weekKey(now);
}

// Lúc kỳ hiện tại kết thúc: nửa đêm VN kế tiếp (DAILY) hoặc 0 giờ thứ Hai kế tiếp giờ VN (WEEKLY).
export function periodResetsAt(period: MissionPeriod, now: Date): Date {
  const vn = new Date(now.getTime() + VN_UTC_OFFSET_MS);
  const weekday = vn.getUTCDay() || 7;
  const days = period === 'DAILY' ? 1 : 8 - weekday;
  const midnight = Date.UTC(
    vn.getUTCFullYear(),
    vn.getUTCMonth(),
    vn.getUTCDate() + days,
  );
  return new Date(midnight - VN_UTC_OFFSET_MS);
}

// Tiến độ mới khi cộng `ref`; null khi không đổi gì (đã đủ, đã nhận, hoặc ref đã tính trong kỳ).
export function applyProgress(
  row: Pick<UserMission, 'progress' | 'status' | 'seenRefs'>,
  target: number,
  ref: string,
): { progress: number; status: UserMissionStatus; seenRefs: string[] } | null {
  if (row.status !== 'IN_PROGRESS' || row.seenRefs.includes(ref)) return null;
  const progress = row.progress + 1;
  return {
    progress,
    status: progress >= target ? 'CLAIMABLE' : 'IN_PROGRESS',
    seenRefs: [...row.seenRefs, ref],
  };
}

// Chuỗi tính theo hôm nay: nhận hôm qua thì nối tiếp (đủ 7 thì bắt đầu chuỗi mới), nhận hôm nay thì giữ, còn lại về 0.
export function streakState(
  row: Pick<LoginStreak, 'day' | 'lastClaimedOn'> | null,
  today: string,
  yesterday: string,
): IStreakState {
  if (!row?.lastClaimedOn) return { day: 0, claimedToday: false };
  if (row.lastClaimedOn === today) return { day: row.day, claimedToday: true };
  if (row.lastClaimedOn === yesterday) {
    return {
      day: row.day >= STREAK_REWARDS.length ? 0 : row.day,
      claimedToday: false,
    };
  }
  return { day: 0, claimedToday: false };
}
