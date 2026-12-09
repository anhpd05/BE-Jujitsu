import { ConflictException, NotFoundException } from '@nestjs/common';
import { RmqContext } from '@nestjs/microservices';
import { Test } from '@nestjs/testing';
import { MatchFinishedDto } from './dto/match-finished.dto';
import { MatchesConsumer } from './matches.consumer';
import { MatchesService } from './matches.service';

// Tin E1 hợp lệ: đỏ thắng trận 52.
const DTO = Object.assign(new MatchFinishedDto(), {
  matchId: 52,
  openId: 'open-a',
  winCorner: 'RED',
  resultType: 'SUBMISSION',
  finishRound: 2,
  finishTime: '1:45',
  description: null,
});

// Dựng consumer qua Nest với MatchesService giả (applyScoringResult trả `outcome` hoặc ném lỗi) và channel giả ghi lại
// lệnh xác nhận tin.
async function setup(outcome: () => Promise<'applied' | 'duplicate'>) {
  const channel = { ack: jest.fn(), nack: jest.fn(), reject: jest.fn() };
  const message = { content: Buffer.from('{}'), fields: {}, properties: {} };
  const moduleRef = await Test.createTestingModule({
    controllers: [MatchesConsumer],
    providers: [
      {
        provide: MatchesService,
        useValue: { applyScoringResult: jest.fn(outcome) },
      },
    ],
  }).compile();
  const consumer = moduleRef.get(MatchesConsumer);
  const context = new RmqContext([message, channel, 'match.finished']);
  return { consumer, context, channel, message };
}

describe('MatchesConsumer', () => {
  it.each(['applied', 'duplicate'] as const)(
    'ghi xong hoặc tin trùng (%s): ack, tin rời queue',
    async (outcome) => {
      const { consumer, context, channel, message } = await setup(
        async () => outcome,
      );
      await consumer.onMatchFinished(DTO, context);
      expect(channel.ack).toHaveBeenCalledWith(message);
      expect(channel.nack).not.toHaveBeenCalled();
      expect(channel.reject).not.toHaveBeenCalled();
    },
  );

  it.each([
    new NotFoundException('MATCH_NOT_FOUND'),
    new ConflictException('MATCH_NOT_PUBLISHED'),
  ])(
    'lỗi nghiệp vụ (%s): nack không trả lại, tin vào DLQ ngay',
    async (error) => {
      const { consumer, context, channel, message } = await setup(async () => {
        throw error;
      });
      await consumer.onMatchFinished(DTO, context);
      expect(channel.nack).toHaveBeenCalledWith(message, false, false);
      expect(channel.ack).not.toHaveBeenCalled();
      expect(channel.reject).not.toHaveBeenCalled();
    },
  );

  it('lỗi hạ tầng (DB rớt): reject trả lại queue để thử lại', async () => {
    const { consumer, context, channel, message } = await setup(async () => {
      throw new Error('connect ECONNREFUSED');
    });
    await consumer.onMatchFinished(DTO, context);
    expect(channel.reject).toHaveBeenCalledWith(message, true);
    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).not.toHaveBeenCalled();
  });

  it('ack ném lỗi (channel vừa đứt): không để lỗi thoát ra ngoài handler', async () => {
    const { consumer, context, channel } = await setup(async () => 'applied');
    channel.ack.mockImplementation(() => {
      throw new Error('Channel closed');
    });
    await expect(
      consumer.onMatchFinished(DTO, context),
    ).resolves.toBeUndefined();
  });
});
