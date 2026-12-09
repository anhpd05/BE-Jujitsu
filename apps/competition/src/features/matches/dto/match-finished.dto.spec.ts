import { RpcException } from '@nestjs/microservices';
import { createRpcValidationPipe } from '@org/messaging/rabbitmq-tcp.transport';
import { MatchFinishedDto } from './match-finished.dto';

// Tin E1 đúng khuôn, bốn trường kết quả để trống (null).
const EMPTY_RESULT = {
  matchId: 52,
  openId: 'open-a',
  winCorner: 'RED',
  resultType: null,
  finishRound: null,
  finishTime: null,
  description: null,
};

// Kiểm payload bằng đúng pipe consumer dùng; trả lỗi pipe ném ra (hoặc undefined khi qua).
async function validationError(payload: object): Promise<unknown> {
  try {
    await createRpcValidationPipe().transform(payload, {
      type: 'body',
      metatype: MatchFinishedDto,
    });
    return undefined;
  } catch (error) {
    return error instanceof RpcException ? error.getError() : error;
  }
}

describe('MatchFinishedDto', () => {
  it('bốn trường kết quả gửi null: hợp lệ', async () => {
    expect(await validationError(EMPTY_RESULT)).toBeUndefined();
  });

  it.each(['resultType', 'finishRound', 'finishTime', 'description'])(
    'thiếu hẳn trường %s: VALIDATION_FAILED chỉ ra đúng trường đó',
    async (field) => {
      const payload = Object.fromEntries(
        Object.entries(EMPTY_RESULT).filter(([key]) => key !== field),
      );
      expect(await validationError(payload)).toEqual({
        code: 'VALIDATION_FAILED',
        fields: [field],
      });
    },
  );

  it('sai kiểu (hiệp là chữ): VALIDATION_FAILED', async () => {
    expect(
      await validationError({ ...EMPTY_RESULT, finishRound: 'hai' }),
    ).toEqual({ code: 'VALIDATION_FAILED', fields: ['finishRound'] });
  });
});
