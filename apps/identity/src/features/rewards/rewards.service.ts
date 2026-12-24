import { randomInt } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, MoreThan, Repository } from 'typeorm';
import {
  PG_INT_MAX,
  REDEMPTION_CODE_ALPHABET,
  REDEMPTION_CODE_PREFIX,
  REDEMPTION_CODE_RANDOM_LENGTH,
} from '../../common/constants';
import { CoinTransaction } from '../missions/entities/coin-transaction.entity';
import { User } from '../users/entities/user.entity';
import { Redemption } from './entities/redemption.entity';
import { Reward } from './entities/reward.entity';

// Đổi Xu lấy quà. Số dư là tổng sổ Xu, không có dòng số dư để khóa, nên mỗi lượt đổi khóa dòng của fan trước: hai lượt
// của cùng một fan luôn chạy lần lượt và lượt sau thấy số Xu đã trừ của lượt trước.
@Injectable()
export class RewardsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Reward) private readonly rewards: Repository<Reward>,
    @InjectRepository(Redemption)
    private readonly redemptions: Repository<Redemption>,
  ) {}

  // Trả mọi quà đang bật theo thứ tự hiển thị, kể cả quà đã hết hoặc hết hạn (app ghi rõ lý do không đổi được).
  listRewards(): Promise<Reward[]> {
    return this.rewards.find({
      where: { isActive: true },
      order: { displayOrder: 'ASC', id: 'ASC' },
    });
  }

  // Trừ Xu, giảm số lượng và tạo mã trong một transaction; trả lượt đổi kèm số dư còn lại. Đã đổi món này rồi thì trả lại
  // lượt cũ, không trừ thêm (mất mạng bấm lại vẫn nhận đúng mã). Không có quà → 404 REWARD_NOT_FOUND; hết hạn, thiếu Xu,
  // hết hàng → 409 REWARD_EXPIRED, NOT_ENOUGH_COINS, REWARD_OUT_OF_STOCK.
  async redeem(
    userId: string,
    rewardId: number,
    now = new Date(),
  ): Promise<{ redemption: Redemption; balance: number }> {
    if (rewardId < 1 || rewardId > PG_INT_MAX) {
      throw new NotFoundException('REWARD_NOT_FOUND');
    }
    return this.dataSource.transaction(async (manager) => {
      const user = await manager.findOne(User, {
        select: { id: true },
        where: { id: userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) throw new NotFoundException('USER_NOT_FOUND');

      const balance =
        (await manager.sum(CoinTransaction, 'amount', { userId })) ?? 0;
      const redeemed = await manager.findOne(Redemption, {
        where: { userId, rewardId },
        relations: { reward: true },
      });
      if (redeemed) return { redemption: redeemed, balance };

      const reward = await manager.findOneBy(Reward, {
        id: rewardId,
        isActive: true,
      });
      if (!reward) throw new NotFoundException('REWARD_NOT_FOUND');
      if (reward.expiresAt <= now) {
        throw new ConflictException('REWARD_EXPIRED');
      }
      if (balance < reward.price) {
        throw new ConflictException('NOT_ENOUGH_COINS');
      }
      // Kiểm và giảm trong một câu UPDATE: nhiều fan giành món cuối cùng thì chỉ một người được.
      const taken = await manager.decrement(
        Reward,
        { id: rewardId, stock: MoreThan(0) },
        'stock',
        1,
      );
      if (!taken.affected) throw new ConflictException('REWARD_OUT_OF_STOCK');

      await manager.insert(CoinTransaction, {
        userId,
        amount: -reward.price,
        reason: 'REWARD',
        ref: String(rewardId),
      });
      const redemption = await manager.save(
        manager.create(Redemption, {
          userId,
          rewardId,
          reward,
          code: generateRedemptionCode(),
          price: reward.price,
          deliveredAt: null,
        }),
      );
      return { redemption, balance: balance - reward.price };
    });
  }

  // Trả mọi lượt đổi của fan, mới nhất trước (mỗi món một lần nên danh sách không dài hơn số quà).
  listMyRedemptions(userId: string): Promise<Redemption[]> {
    return this.redemptions.find({
      where: { userId },
      relations: { reward: true },
      order: { id: 'DESC' },
    });
  }

  // Trả một trang lượt đổi cho BTC, mới nhất trước, kèm fan và quà; có `code` thì chỉ tìm đúng mã đó.
  async listRedemptions(query: { page: number; limit: number; code?: string }) {
    const [items, total] = await this.redemptions.findAndCount({
      where: query.code ? { code: query.code } : {},
      relations: { reward: true, user: true },
      order: { id: 'DESC' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      withDeleted: true, // fan đã xóa tài khoản vẫn phải hiện để đối chiếu
    });
    return { items, total, page: query.page, limit: query.limit };
  }

  // Đánh dấu đã trao quà cho mã `code`. Mã không có → 404 REDEMPTION_NOT_FOUND; đã trao rồi → 409
  // REDEMPTION_ALREADY_DELIVERED, nên mỗi mã chỉ nhận quà được một lần dù hai người bấm cùng lúc.
  async deliver(code: string, now = new Date()): Promise<Redemption> {
    const result = await this.redemptions.update(
      { code, deliveredAt: IsNull() },
      { deliveredAt: now },
    );
    const redemption = await this.redemptions.findOne({
      where: { code },
      relations: { reward: true, user: true },
      withDeleted: true,
    });
    if (!redemption) throw new NotFoundException('REDEMPTION_NOT_FOUND');
    if (!result.affected) {
      throw new ConflictException('REDEMPTION_ALREADY_DELIVERED');
    }
    return redemption;
  }
}

// Mã đổi quà ngẫu nhiên dạng GQ-XXXXXXXX.
function generateRedemptionCode(): string {
  let random = '';
  for (let i = 0; i < REDEMPTION_CODE_RANDOM_LENGTH; i += 1) {
    random +=
      REDEMPTION_CODE_ALPHABET[randomInt(REDEMPTION_CODE_ALPHABET.length)];
  }
  return `${REDEMPTION_CODE_PREFIX}${random}`;
}
