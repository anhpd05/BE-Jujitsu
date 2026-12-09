import { ConflictException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { RpcException } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import {
  isBusinessError,
  RmqSettleFilter,
  RpcErrorCodeFilter,
} from './rabbitmq-tcp.transport';

// Host giả cho filter RPC: switchToRpc().getData() = args[0], getContext() = args[1].
const rpcHost = (context: unknown) => new ExecutionContextHost([{}, context]);

describe('RabbitMQ', () => {
  it('lỗi 4xx là lỗi nghiệp vụ (tin vào DLQ ngay)', () => {
    expect(isBusinessError(new ConflictException('X'))).toBe(true);
  });

  it('lỗi không phải HttpException là lỗi hạ tầng (cho thử lại)', () => {
    expect(isBusinessError(new Error('x'))).toBe(false);
  });

  it('lỗi ném ra trước thân handler thì nack không requeue', () => {
    const nack = jest.fn();
    const message = { content: Buffer.from('{}'), fields: {}, properties: {} };
    const host = rpcHost({
      getChannelRef: () => ({ nack }),
      getMessage: () => message,
    });

    new RmqSettleFilter().catch(new Error('x'), host);

    expect(nack).toHaveBeenCalledTimes(1);
    expect(nack).toHaveBeenCalledWith(message, false, false);
  });
});

describe('TCP errors', () => {
  const errorOf = (exception: unknown) =>
    firstValueFrom(
      new RpcErrorCodeFilter().catch(exception, rpcHost({})),
    ).catch((error: unknown) => error);

  it('HttpException thành { code, status }', async () => {
    await expect(
      errorOf(new ConflictException('MATCH_IS_BYE')),
    ).resolves.toEqual({
      code: 'MATCH_IS_BYE',
      status: 409,
    });
  });

  it('lỗi lạ thành INTERNAL_ERROR', async () => {
    await expect(errorOf(new Error('boom'))).resolves.toEqual({
      code: 'INTERNAL_ERROR',
    });
  });

  it('RpcException giữ nguyên nội dung', async () => {
    await expect(errorOf(new RpcException({ code: 'X' }))).resolves.toEqual({
      code: 'X',
    });
  });
});
