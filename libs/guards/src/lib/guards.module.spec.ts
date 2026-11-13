import { Test } from '@nestjs/testing';
import { GuardsModule } from './guards.module';

describe('GuardsModule', () => {
  // Module phải dựng được qua DI của Nest khi app import nó; lỗi cấu hình decorator lộ ra ở đây.
  it('được Nest nạp khi một app import', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [GuardsModule],
    }).compile();

    expect(moduleRef.get(GuardsModule)).toBeInstanceOf(GuardsModule);
    await moduleRef.close();
  });
});
