import { Test } from '@nestjs/testing';
import { InterceptorsModule } from './interceptors.module';

describe('InterceptorsModule', () => {
  // Module phải dựng được qua DI của Nest khi app import nó; lỗi cấu hình decorator lộ ra ở đây.
  it('được Nest nạp khi một app import', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [InterceptorsModule],
    }).compile();

    expect(moduleRef.get(InterceptorsModule)).toBeInstanceOf(InterceptorsModule);
    await moduleRef.close();
  });
});
