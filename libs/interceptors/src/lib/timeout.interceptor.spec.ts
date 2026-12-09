import { RequestTimeoutException } from '@nestjs/common';
import { lastValueFrom, NEVER, type Observable, of, throwError } from 'rxjs';
import { TimeoutInterceptor } from './timeout.interceptor';

const run = (stream: Observable<unknown>, ms: number) =>
  lastValueFrom(
    new TimeoutInterceptor(ms).intercept({} as never, {
      handle: () => stream,
    }),
  );

describe('TimeoutInterceptor', () => {
  it('trả kết quả khi kịp hạn', async () => {
    await expect(run(of('ok'), 50)).resolves.toBe('ok');
  });

  it('quá hạn thì 408 REQUEST_TIMEOUT', async () => {
    const error = await run(NEVER, 20).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RequestTimeoutException);
    expect((error as RequestTimeoutException).message).toBe('REQUEST_TIMEOUT');
  });

  it('lỗi khác đi qua nguyên vẹn', async () => {
    const boom = new Error('boom');
    await expect(
      run(
        throwError(() => boom),
        50,
      ),
    ).rejects.toBe(boom);
  });
});
