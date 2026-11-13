import { Test } from '@nestjs/testing';
import { ConfigurationModule } from './configuration.module';

describe('ConfigurationModule', () => {
  // Module phải dựng được qua DI của Nest khi app import nó; lỗi cấu hình decorator lộ ra ở đây.
  it('được Nest nạp khi một app import', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigurationModule],
    }).compile();

    expect(moduleRef.get(ConfigurationModule)).toBeInstanceOf(ConfigurationModule);
    await moduleRef.close();
  });
});
