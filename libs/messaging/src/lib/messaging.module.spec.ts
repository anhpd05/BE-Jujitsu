import { Test } from '@nestjs/testing';
import { MessagingModule } from './messaging.module';

describe('MessagingModule', () => {
  // Module phải dựng được qua DI của Nest khi app import nó; lỗi cấu hình decorator lộ ra ở đây.
  it('được Nest nạp khi một app import', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [MessagingModule],
    }).compile();

    expect(moduleRef.get(MessagingModule)).toBeInstanceOf(MessagingModule);
    await moduleRef.close();
  });
});
