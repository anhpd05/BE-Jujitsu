import { Test } from '@nestjs/testing';
import { MiddlewaresModule } from './middlewares.module';

describe('MiddlewaresModule', () => {
  // Module phải dựng được qua DI của Nest khi app import nó; lỗi cấu hình decorator lộ ra ở đây.
  it('được Nest nạp khi một app import', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [MiddlewaresModule],
    }).compile();

    expect(moduleRef.get(MiddlewaresModule)).toBeInstanceOf(MiddlewaresModule);
    await moduleRef.close();
  });
});
