import { CircuitBreaker, CircuitOpenError } from './circuit-breaker';

describe('CircuitBreaker', () => {
  let now = 0;
  const clock = () => now;
  const infra = new Error('infra');
  const business = new Error('business');
  const isFailure = (e: unknown) => e === infra;
  const fail = (e: Error) => () => Promise.reject(e);
  const ok = () => Promise.resolve('ok');

  // Gọi rồi bỏ qua lỗi, để dồn lỗi vào breaker.
  const swallow = (breaker: CircuitBreaker, call: () => Promise<unknown>) =>
    breaker.run(call, isFailure).catch(() => undefined);

  beforeEach(() => {
    now = 0;
  });

  it('đủ ngưỡng lỗi hạ tầng liên tiếp → mở mạch, lượt sau bị từ chối ngay, không gọi thật', async () => {
    const breaker = new CircuitBreaker(3, 10_000, clock);
    for (let i = 0; i < 3; i++) await swallow(breaker, fail(infra));
    const call = jest.fn(ok);
    await expect(breaker.run(call, isFailure)).rejects.toBeInstanceOf(
      CircuitOpenError,
    );
    expect(call).not.toHaveBeenCalled();
    expect(breaker.isOpen()).toBe(true);
  });

  it('dưới ngưỡng thì vẫn gọi thật; một lần thành công xóa bộ đếm', async () => {
    const breaker = new CircuitBreaker(3, 10_000, clock);
    await swallow(breaker, fail(infra));
    await swallow(breaker, fail(infra));
    await expect(breaker.run(ok, isFailure)).resolves.toBe('ok');
    await swallow(breaker, fail(infra));
    await swallow(breaker, fail(infra));
    expect(breaker.isOpen()).toBe(false);
  });

  it('lỗi nghiệp vụ không tính, ném nguyên lỗi và không mở mạch', async () => {
    const breaker = new CircuitBreaker(2, 10_000, clock);
    for (let i = 0; i < 5; i++) {
      await expect(breaker.run(fail(business), isFailure)).rejects.toBe(
        business,
      );
    }
    expect(breaker.isOpen()).toBe(false);
  });

  it('hết thời gian mở → cho một lượt thử: thành công thì đóng mạch', async () => {
    const breaker = new CircuitBreaker(2, 10_000, clock);
    await swallow(breaker, fail(infra));
    await swallow(breaker, fail(infra));
    now = 10_000;
    await expect(breaker.run(ok, isFailure)).resolves.toBe('ok');
    expect(breaker.isOpen()).toBe(false);
  });

  it('hết thời gian mở → lượt thử lại lỗi thì mở lại ngay thêm một kỳ', async () => {
    const breaker = new CircuitBreaker(2, 10_000, clock);
    await swallow(breaker, fail(infra));
    await swallow(breaker, fail(infra));
    now = 10_000;
    await swallow(breaker, fail(infra));
    expect(breaker.isOpen()).toBe(true);
    now = 19_999;
    expect(breaker.isOpen()).toBe(true);
    now = 20_000;
    expect(breaker.isOpen()).toBe(false);
  });
});
