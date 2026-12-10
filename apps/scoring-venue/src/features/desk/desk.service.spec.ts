import type { ConfigService } from '@nestjs/config';
import type { RedisClient } from '@org/configuration/redis.module';
import { DeskService } from './desk.service';

function setup() {
  const keys = new Map<string, { value: string; ttl: number }>();
  const redis = {
    set: async (key: string, value: string, options: { EX: number }) =>
      keys.set(key, { value, ttl: options.EX }),
    exists: async (key: string) => (keys.has(key) ? 1 : 0),
    del: async (key: string) => keys.delete(key),
  } as unknown as RedisClient;
  const config = {
    getOrThrow: () => '123456',
  } as unknown as ConfigService;
  return { keys, service: new DeskService(redis, config) };
}

describe('DeskService', () => {
  it('đúng mã: phát token sống 24 giờ, token đó hợp lệ', async () => {
    const { keys, service } = setup();
    const { token } = await service.login('123456');
    expect(keys.get(`venue:desk-session:${token}`)?.ttl).toBe(24 * 60 * 60);
    expect(await service.isValid(token)).toBe(true);
  });

  it('sai mã (kể cả khác độ dài) → 401 DESK_CODE_INVALID, không tạo phiên', async () => {
    const { keys, service } = setup();
    await expect(service.login('654321')).rejects.toThrow('DESK_CODE_INVALID');
    await expect(service.login('1')).rejects.toThrow('DESK_CODE_INVALID');
    expect(keys.size).toBe(0);
  });

  it('rời bàn: token bị thu hồi ngay, không chờ hết 24 giờ', async () => {
    const { service } = setup();
    const { token } = await service.login('123456');
    await service.logout(token);
    expect(await service.isValid(token)).toBe(false);
  });

  it('token lạ, rỗng hoặc không phải chuỗi → không hợp lệ', async () => {
    const { service } = setup();
    expect(await service.isValid('khong-co')).toBe(false);
    expect(await service.isValid('')).toBe(false);
    expect(await service.isValid(undefined)).toBe(false);
  });
});
