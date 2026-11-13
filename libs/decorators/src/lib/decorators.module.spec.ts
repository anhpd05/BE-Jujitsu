import { Test } from '@nestjs/testing';
import { DecoratorsModule } from './decorators.module';

describe('DecoratorsModule', () => {
  // Module phải dựng được qua DI của Nest khi app import nó; lỗi cấu hình decorator lộ ra ở đây.
  it('được Nest nạp khi một app import', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [DecoratorsModule],
    }).compile();

    expect(moduleRef.get(DecoratorsModule)).toBeInstanceOf(DecoratorsModule);
    await moduleRef.close();
  });
});
