import { BadRequestException, ConflictException } from '@nestjs/common';
import type { RedisClient } from '@org/configuration/redis.module';
import type { Repository } from 'typeorm';
import { CART_MAX_ITEMS, CART_TTL_SECONDS } from '../../common/constants';
import type { ProductVariant } from '../products/entities/product-variant.entity';
import { CartService } from './cart.service';

const USER_ID = 'us_1';
const CART_KEY = 'commerce:cart:us_1';

// Biến thể mẫu của test: chỉ có trường mà CartService đọc (product là bản rút gọn của Product).
interface ITestVariant {
  id: number;
  productId: number;
  name: string;
  price: number;
  stock: number;
  isActive: boolean;
  product: { id: number; name: string; isActive: boolean };
}

// Dựng CartService với Redis và Repository<ProductVariant> giả. `stored` là hash giỏ đang có trong Redis;
// `variant` là biến thể tìm thấy (null = không có).
function createCartServiceWithMocks(options: {
  stored?: Record<string, string>;
  variant?: ITestVariant | null;
}) {
  const stored = options.stored ?? {};
  const exec = jest.fn(async () => []);
  const multi = {
    hSet: jest.fn().mockReturnThis(),
    expire: jest.fn().mockReturnThis(),
    exec,
  };
  const redis = {
    hGetAll: jest.fn(async () => stored),
    hExists: jest.fn(async (_key: string, field: string) => field in stored),
    hLen: jest.fn(async () => Object.keys(stored).length),
    hDel: jest.fn(async () => 1),
    del: jest.fn(async () => 1),
    multi: jest.fn(() => multi),
  };
  const variants = {
    findOne: jest.fn(async () => options.variant ?? null),
    find: jest.fn(async () => (options.variant ? [options.variant] : [])),
  };
  const service = new CartService(
    redis as unknown as RedisClient,
    variants as unknown as Repository<ProductVariant>,
  );
  return { service, redis, multi };
}

const SELLABLE_VARIANT: ITestVariant = {
  id: 7,
  productId: 3,
  name: 'M',
  price: 450000,
  stock: 5,
  isActive: true,
  product: { id: 3, name: 'Võ phục', isActive: true },
};

describe('CartService.setItemQuantity', () => {
  it('ghi số lượng vào hash của fan và đặt hạn 30 ngày', async () => {
    const { service, multi } = createCartServiceWithMocks({
      variant: SELLABLE_VARIANT,
    });
    await service.setItemQuantity(USER_ID, 7, 2);
    expect(multi.hSet).toHaveBeenCalledWith(CART_KEY, '7', '2');
    expect(multi.expire).toHaveBeenCalledWith(CART_KEY, CART_TTL_SECONDS);
  });

  it('số lượng 0 → bỏ món khỏi hash, không hỏi DB', async () => {
    const { service, redis } = createCartServiceWithMocks({
      stored: { '7': '2' },
    });
    await service.setItemQuantity(USER_ID, 7, 0);
    expect(redis.hDel).toHaveBeenCalledWith(CART_KEY, '7');
  });

  it('vượt tồn kho → 409 OUT_OF_STOCK, không ghi giỏ', async () => {
    const { service, multi } = createCartServiceWithMocks({
      variant: SELLABLE_VARIANT,
    });
    await expect(service.setItemQuantity(USER_ID, 7, 6)).rejects.toThrow(
      new ConflictException('OUT_OF_STOCK'),
    );
    expect(multi.hSet).not.toHaveBeenCalled();
  });

  it('biến thể ngừng bán → 409 VARIANT_NOT_FOR_SALE', async () => {
    const { service } = createCartServiceWithMocks({
      variant: { ...SELLABLE_VARIANT, isActive: false },
    });
    await expect(service.setItemQuantity(USER_ID, 7, 1)).rejects.toThrow(
      new ConflictException('VARIANT_NOT_FOR_SALE'),
    );
  });

  it('giỏ đã đủ số món mà thêm món mới → 400 CART_FULL, sửa số lượng món có sẵn vẫn được', async () => {
    const full = Object.fromEntries(
      Array.from({ length: CART_MAX_ITEMS }, (_, i) => [String(100 + i), '1']),
    );
    const adding = createCartServiceWithMocks({
      stored: full,
      variant: SELLABLE_VARIANT,
    });
    await expect(adding.service.setItemQuantity(USER_ID, 7, 1)).rejects.toThrow(
      new BadRequestException('CART_FULL'),
    );
    const editing = createCartServiceWithMocks({
      stored: { ...full, '7': '1' },
      variant: SELLABLE_VARIANT,
    });
    await editing.service.setItemQuantity(USER_ID, 7, 3);
    expect(editing.multi.hSet).toHaveBeenCalledWith(CART_KEY, '7', '3');
  });
});

describe('CartService.readQuantities', () => {
  it('bỏ qua dòng hỏng trong Redis (không phải số, số lượng ≤ 0)', async () => {
    const { service } = createCartServiceWithMocks({
      stored: { '7': '2', abc: '1', '8': 'x', '9': '0' },
    });
    expect([...(await service.readQuantities(USER_ID))]).toEqual([[7, 2]]);
  });
});

describe('CartService.getCart', () => {
  it('món đủ hàng được tính tiền (miễn phí giao); món thiếu hàng available=false và không tính', async () => {
    const enough = createCartServiceWithMocks({
      stored: { '7': '2' },
      variant: SELLABLE_VARIANT,
    });
    const cart = await enough.service.getCart(USER_ID);
    expect(cart.lines[0]).toMatchObject({
      variantId: 7,
      quantity: 2,
      available: true,
    });
    expect(cart.itemsTotal).toBe(900000);
    expect(cart.shippingFee).toBe(0);
    expect(cart.total).toBe(900000);

    const short = createCartServiceWithMocks({
      stored: { '7': '9' },
      variant: SELLABLE_VARIANT,
    });
    const shortCart = await short.service.getCart(USER_ID);
    expect(shortCart.lines[0].available).toBe(false);
    expect(shortCart.total).toBe(0);
  });
});
