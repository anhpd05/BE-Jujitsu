import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createClient } from 'redis';
import { connectRedis, REDIS_CLIENT, RedisModule } from './redis.module';

jest.mock('redis', () => ({ createClient: jest.fn() }));

const URL = 'redis://127.0.0.1:16379';
const create = createClient as jest.Mock;

function fakeClient(connect: () => Promise<unknown> = () => Promise.resolve()) {
  return {
    isOpen: true,
    on: jest.fn(),
    connect: jest.fn(connect),
    destroy: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined),
  };
}

describe('connectRedis', () => {
  it('reject khi không kết nối được trong hạn', async () => {
    create.mockReturnValue(fakeClient(() => new Promise(() => undefined)));
    await expect(connectRedis(URL, 20)).rejects.toThrow('sau 20 ms');
  });
});

describe('RedisModule', () => {
  it('tạo client từ REDIS_URL và đóng nó khi module tắt', async () => {
    const client = fakeClient();
    create.mockReturnValue(client);

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validate: () => ({ REDIS_URL: URL }),
        }),
        RedisModule,
      ],
    }).compile();

    expect(moduleRef.get(REDIS_CLIENT)).toBe(client);
    expect(create).toHaveBeenLastCalledWith(
      expect.objectContaining({ url: URL }),
    );

    await moduleRef.close();
    expect(client.close).toHaveBeenCalled();
  });
});
