import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createClient } from 'redis';
import { connectRedis, reconnectDelay, REDIS_CLIENT, type RedisClient, RedisModule, RedisShutdown } from './redis.module';

jest.mock('redis', () => ({ createClient: jest.fn() }));

const URL = 'redis://127.0.0.1:16379';

// Client giả: đủ các hàm mà connectRedis và RedisShutdown dùng.
function fakeClient(connect: () => Promise<unknown> = () => Promise.resolve()) {
  return {
    isOpen: true,
    on: jest.fn(),
    connect: jest.fn(connect),
    destroy: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined),
  };
}

const create = createClient as jest.Mock;

describe('connectRedis', () => {
  it('trả client đã kết nối, gắn listener error và tắt hàng đợi offline', async () => {
    const client = fakeClient();
    create.mockReturnValue(client);

    await expect(connectRedis(URL)).resolves.toBe(client);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ url: URL, disableOfflineQueue: true }));
    expect(client.on).toHaveBeenCalledWith('error', expect.any(Function));
  });

  it('dừng khởi động và hủy client khi không kết nối được trong thời hạn', async () => {
    const client = fakeClient(() => new Promise(() => undefined));
    create.mockReturnValue(client);

    await expect(connectRedis(URL, 20)).rejects.toThrow('Không kết nối được Redis sau 20 ms');
    expect(client.destroy).toHaveBeenCalled();
  });
});

describe('reconnectDelay', () => {
  it('giãn dần theo cấp số nhân, cộng ngẫu nhiên dưới 200 ms, tối đa 2 giây', () => {
    expect(reconnectDelay(0)).toBeGreaterThanOrEqual(50);
    expect(reconnectDelay(0)).toBeLessThan(250);
    expect(reconnectDelay(100)).toBeGreaterThanOrEqual(2000);
    expect(reconnectDelay(100)).toBeLessThan(2200);
  });
});

describe('RedisShutdown', () => {
  afterEach(() => jest.useRealTimers());

  it('đóng kết nối khi app tắt', async () => {
    const client = fakeClient();
    await new RedisShutdown(client as unknown as RedisClient).onApplicationShutdown();
    expect(client.close).toHaveBeenCalled();
    expect(client.destroy).not.toHaveBeenCalled();
  });

  it('bỏ qua khi kết nối đã đóng', async () => {
    const client = { ...fakeClient(), isOpen: false };
    await new RedisShutdown(client as unknown as RedisClient).onApplicationShutdown();
    expect(client.close).not.toHaveBeenCalled();
  });

  it('cắt kết nối khi đóng quá 3 giây, để tiến trình thoát kịp', async () => {
    jest.useFakeTimers();
    const client = { ...fakeClient(), close: jest.fn(() => new Promise(() => undefined)) };
    const done = new RedisShutdown(client as unknown as RedisClient).onApplicationShutdown();

    await jest.advanceTimersByTimeAsync(3000);
    await done;
    expect(client.destroy).toHaveBeenCalled();
  });
});

describe('RedisModule', () => {
  it('tạo client từ REDIS_URL đã kiểm và đóng nó khi module tắt', async () => {
    const client = fakeClient();
    create.mockReturnValue(client);

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: () => ({ REDIS_URL: URL }) }),
        RedisModule,
      ],
    }).compile();

    expect(moduleRef.get(REDIS_CLIENT)).toBe(client);
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ url: URL }));

    await moduleRef.close();
    expect(client.close).toHaveBeenCalled();
  });
});
