// Ném ra khi mạch đang mở: lời gọi bị từ chối ngay, không chạm tới service phía sau.
export class CircuitOpenError extends Error {
  constructor() {
    super('CIRCUIT_OPEN');
  }
}

// Circuit breaker đếm lỗi hạ tầng liên tiếp: đủ `threshold` lần thì mở mạch `openMs` ms (từ chối ngay, không chờ
// timeout); hết hạn thì cho lượt kế tiếp đi qua làm lượt thử: thành công đóng mạch, lỗi thì mở lại thêm một kỳ.
// Lỗi nghiệp vụ (isFailure trả false) không tính và xóa bộ đếm, vì service phía sau vẫn đang trả lời.
// shortcut: lượt thử không khóa nên nhiều request đồng thời cùng đi qua; tải S1 thấp (vài lệnh/s) nên chấp nhận.
export class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;

  constructor(
    private readonly threshold: number,
    private readonly openMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  // Mạch đang mở (đang từ chối lời gọi) hay không.
  isOpen(): boolean {
    return this.now() < this.openUntil;
  }

  // Chạy `call` qua breaker; mạch mở thì ném CircuitOpenError, ngược lại trả/ném đúng kết quả của `call`.
  async run<T>(
    call: () => Promise<T>,
    isFailure: (error: unknown) => boolean,
  ): Promise<T> {
    if (this.isOpen()) throw new CircuitOpenError();
    try {
      const result = await call();
      this.failures = 0;
      return result;
    } catch (error) {
      if (!isFailure(error)) this.failures = 0;
      else if (++this.failures >= this.threshold)
        this.openUntil = this.now() + this.openMs;
      throw error;
    }
  }
}
