import { ClientProxy, RmqRecord } from '@nestjs/microservices';
import type { IMatchFinishedEvent } from '@org/messaging/scoring-competition.contract';
import { of, throwError, TimeoutError } from 'rxjs';
import { CompetitionClient, toHttpError } from './competition.client';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';

describe('toHttpError', () => {
  it.each([
    [{ code: 'MATCH_IS_BYE', status: 409 }, 409, 'MATCH_IS_BYE'],
    [{ code: 'MATCH_NOT_FOUND', status: 404 }, 404, 'MATCH_NOT_FOUND'],
    [
      { code: 'VALIDATION_FAILED', fields: ['matchId'] },
      502,
      'COMPETITION_CONTRACT_MISMATCH',
    ],
    [
      'There is no matching message handler defined in the remote service.',
      502,
      'COMPETITION_CONTRACT_MISMATCH',
    ],
    [new TimeoutError(), 504, 'COMPETITION_TIMEOUT'],
    [{ code: 'INTERNAL_ERROR' }, 503, 'COMPETITION_UNAVAILABLE'],
    [
      Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:4002'), {
        code: 'ECONNREFUSED',
      }),
      503,
      'COMPETITION_UNAVAILABLE',
    ],
  ])('đổi %j thành %i %s', (error, status, message) => {
    const http = toHttpError(error);
    expect(http.getStatus()).toBe(status);
    expect(http.message).toBe(message);
  });
});

describe('CompetitionClient', () => {
  const tcp = { send: jest.fn() };
  const rmq = { emit: jest.fn() };
  const client = new CompetitionClient(
    tcp as unknown as ClientProxy,
    rmq as unknown as ClientProxy,
  );
  const event: IMatchFinishedEvent = {
    matchId: 1,
    openId: 'a',
    winCorner: 'RED',
    resultType: 'KO',
    finishRound: 1,
    finishTime: '01:00',
    description: 'x',
  } as unknown as IMatchFinishedEvent;

  afterEach(() => jest.restoreAllMocks());
  beforeEach(() => {
    tcp.send.mockReset();
    rmq.emit.mockReset();
  });

  describe('matchFinished', () => {
    it('resolve khi broker xác nhận, gửi RmqRecord đã build đủ options', async () => {
      rmq.emit.mockReturnValue(of(undefined));
      await expect(client.matchFinished(event)).resolves.toBeUndefined();
      const [pattern, record] = rmq.emit.mock.calls[0];
      expect(pattern).toBe('match.finished');
      expect(record).toBeInstanceOf(RmqRecord);
      expect(record.data).toEqual(event);
      expect(record.options).toEqual({ persistent: true, timeout: 5000 });
    });

    it('lỗi broker thành 503 BROKER_UNAVAILABLE và không log URL có mật khẩu', async () => {
      const warn = jest
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      rmq.emit.mockReturnValue(
        throwError(() => ({
          err: new Error('x'),
          url: 'amqp://u:secret@h',
        })),
      );
      await expect(client.matchFinished(event)).rejects.toMatchObject({
        status: 503,
        message: 'BROKER_UNAVAILABLE',
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).not.toContain('secret');
    });
  });

  describe('circuit breaker S1', () => {
    // Client riêng cho từng test để trạng thái mạch không dính sang test khác.
    const fresh = () =>
      new CompetitionClient(
        tcp as unknown as ClientProxy,
        rmq as unknown as ClientProxy,
      );
    const refused = () =>
      throwError(() =>
        Object.assign(new Error('connect ECONNREFUSED'), {
          code: 'ECONNREFUSED',
        }),
      );

    it('5 lần competition sập liên tiếp → lần 6 trả 503 COMPETITION_CIRCUIT_OPEN ngay, không gọi TCP', async () => {
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const c = fresh();
      tcp.send.mockImplementation(refused);
      for (let i = 0; i < 5; i++) {
        await expect(
          c.start({ matchId: 1, openId: 'a' }),
        ).rejects.toMatchObject({ message: 'COMPETITION_UNAVAILABLE' });
      }
      await expect(c.start({ matchId: 1, openId: 'a' })).rejects.toMatchObject({
        status: 503,
        message: 'COMPETITION_CIRCUIT_OPEN',
      });
      expect(tcp.send).toHaveBeenCalledTimes(5);
      expect(Logger.prototype.warn).toHaveBeenCalledTimes(1);
    });

    it('câu hỏi của khán giả mở mạch → lệnh của bàn trọng tài vẫn gọi được', async () => {
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const c = fresh();
      tcp.send.mockImplementation(refused);
      for (let i = 0; i < 5; i++)
        await c.matchPublicCheck({ matchId: 1 }).catch(() => undefined);
      await expect(c.matchPublicCheck({ matchId: 1 })).rejects.toMatchObject({
        message: 'COMPETITION_CIRCUIT_OPEN',
      });

      const reply = { matchId: 1, status: 'FIGHTING', openId: 'a' };
      tcp.send.mockReturnValue(of(reply));
      await expect(c.start({ matchId: 1, openId: 'a' })).resolves.toEqual(
        reply,
      );
    });

    it('S1_CIRCUIT_BREAKER=false → không bao giờ mở mạch, lần nào cũng gọi TCP', async () => {
      const c = new CompetitionClient(
        tcp as unknown as ClientProxy,
        rmq as unknown as ClientProxy,
        { get: () => false } as unknown as ConfigService,
      );
      tcp.send.mockImplementation(refused);
      for (let i = 0; i < 8; i++) {
        await expect(
          c.start({ matchId: 1, openId: 'a' }),
        ).rejects.toMatchObject({ message: 'COMPETITION_UNAVAILABLE' });
      }
      expect(tcp.send).toHaveBeenCalledTimes(8);
    });

    it('lỗi nghiệp vụ lặp lại không mở mạch', async () => {
      const c = fresh();
      tcp.send.mockReturnValue(
        throwError(() => ({ code: 'MATCH_IS_BYE', status: 409 })),
      );
      for (let i = 0; i < 6; i++) {
        await expect(
          c.start({ matchId: 1, openId: 'a' }),
        ).rejects.toMatchObject({ status: 409 });
      }
      expect(tcp.send).toHaveBeenCalledTimes(6);
    });
  });

  describe('start', () => {
    it('trả đúng reply của competition', async () => {
      const reply = { matchId: 1, status: 'FIGHTING', openId: 'a' };
      tcp.send.mockReturnValue(of(reply));
      await expect(client.start({ matchId: 1, openId: 'a' })).resolves.toEqual(
        reply,
      );
      expect(tcp.send).toHaveBeenCalledWith('match.start', {
        matchId: 1,
        openId: 'a',
      });
    });

    it('lỗi nghiệp vụ của competition giữ nguyên mã và status', async () => {
      tcp.send.mockReturnValue(
        throwError(() => ({ code: 'MATCH_IS_BYE', status: 409 })),
      );
      await expect(
        client.start({ matchId: 1, openId: 'a' }),
      ).rejects.toMatchObject({ status: 409, message: 'MATCH_IS_BYE' });
    });
  });
});
