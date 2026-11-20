import { ServiceUnavailableException } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { HealthController } from './health.controller';

// Chạy Terminus thật với một DataSource giả: kiểm đúng hành vi /health mà Docker healthcheck thấy.
describe('HealthController', () => {
  const query = jest.fn();
  let controller: HealthController;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TerminusModule.forRoot({ logger: false })],
      controllers: [HealthController],
      providers: [{ provide: DataSource, useValue: { options: { type: 'postgres' }, query } }],
    }).compile();
    controller = await moduleRef.resolve(HealthController);
  });

  beforeEach(() => query.mockReset());

  it('trả ok khi identity_db trả lời', async () => {
    query.mockResolvedValue([{ '?column?': 1 }]);
    await expect(controller.check()).resolves.toMatchObject({
      status: 'ok',
      info: { identity_db: { status: 'up' } },
    });
  });

  it('trả 503 khi không kết nối được identity_db', async () => {
    query.mockRejectedValue(new Error('connect ECONNREFUSED'));
    await expect(controller.check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('trả 503 khi identity_db treo quá thời hạn, không treo theo', async () => {
    query.mockReturnValue(new Promise(() => undefined));
    await expect(controller.check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
