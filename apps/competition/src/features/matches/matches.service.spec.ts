import { ConflictException } from '@nestjs/common';
import { planResultChanges } from './matches.service';
import type { INextMatchState, IResultTarget } from './types/matches.types';

// Trận đang ghi: hồ sơ 11 góc đỏ, 12 góc xanh; người thắng vào góc xanh của trận kế.
const TARGET: IResultTarget = {
  redRegistrationId: 11,
  blueRegistrationId: 12,
  nextCorner: 'BLUE',
};

// Trận kế (bán kết số 7): góc đỏ đã có hồ sơ 20, góc xanh chờ người thắng.
function buildNextMatch(
  changes: Partial<INextMatchState> = {},
): INextMatchState {
  return {
    status: 'SCHEDULED',
    redRegistrationId: 20,
    blueRegistrationId: null,
    roundLabel: 'Bán kết',
    boutNumber: 7,
    ...changes,
  };
}

const RELOAD_WARNING =
  'Màn chấm điểm của trọng tài đang mở không tự cập nhật — báo trọng tài tải lại. Màn khán giả tự làm mới theo chu kỳ.';

describe('planResultChanges', () => {
  it('đỏ thắng, trận kế chờ đấu: góc xanh trận kế = người đỏ; báo nhánh đã cập nhật rồi nhắc trọng tài tải lại', () => {
    const result = planResultChanges(
      TARGET,
      buildNextMatch(),
      'RED',
      'Nguyễn Văn A',
      true,
    );
    expect(result).toEqual({
      nextCornerValue: 11,
      notices: [
        {
          text: 'Nhánh đấu đã cập nhật: Nguyễn Văn A vào bán kết (trận #7).',
          tone: 'info',
        },
        { text: RELOAD_WARNING, tone: 'warn' },
      ],
    });
  });

  it('xanh thắng: góc trận kế = người xanh; trận kế chưa có số thì ghi "chưa có số"', () => {
    const result = planResultChanges(
      TARGET,
      buildNextMatch({ boutNumber: null }),
      'BLUE',
      'Trần Văn B',
      true,
    );
    expect(result.nextCornerValue).toBe(12);
    expect(result.notices[0].text).toBe(
      'Nhánh đấu đã cập nhật: Trần Văn B vào bán kết (trận #chưa có số).',
    );
  });

  it('sửa kết quả đổi người thắng khi trận kế còn chờ đấu: ghi đè người thắng mới', () => {
    const result = planResultChanges(
      TARGET,
      buildNextMatch({ blueRegistrationId: 11 }),
      'BLUE',
      'Trần Văn B',
      true,
    );
    expect(result.nextCornerValue).toBe(12);
  });

  it('trận kế đã xong với đúng người thắng (sửa cách thắng, giữ góc thắng): không lỗi', () => {
    const result = planResultChanges(
      TARGET,
      buildNextMatch({ status: 'FINISHED', blueRegistrationId: 11 }),
      'RED',
      'Nguyễn Văn A',
      true,
    );
    expect(result.nextCornerValue).toBe(11);
  });

  it('trận kế đã xong hoặc đang đấu với người khác người thắng mới → 409 NEXT_MATCH_STARTED', () => {
    for (const status of ['FINISHED', 'FIGHTING'] as const) {
      expect(() =>
        planResultChanges(
          TARGET,
          buildNextMatch({ status, blueRegistrationId: 11 }),
          'BLUE',
          'Trần Văn B',
          true,
        ),
      ).toThrow(new ConflictException('NEXT_MATCH_STARTED'));
    }
  });

  it('người thắng vào góc đỏ của trận kế: so với góc đỏ, không so góc xanh', () => {
    expect(() =>
      planResultChanges(
        { ...TARGET, nextCorner: 'RED' },
        buildNextMatch({ status: 'FIGHTING', redRegistrationId: 11 }),
        'RED',
        'Nguyễn Văn A',
        true,
      ),
    ).not.toThrow();
    expect(() =>
      planResultChanges(
        { ...TARGET, nextCorner: 'RED' },
        buildNextMatch({ status: 'FIGHTING', redRegistrationId: 11 }),
        'BLUE',
        'Trần Văn B',
        true,
      ),
    ).toThrow(new ConflictException('NEXT_MATCH_STARTED'));
  });

  it('chung kết KO (không có trận kế): báo kết quả chung cuộc, không có giá trị góc trận kế', () => {
    const result = planResultChanges(
      { ...TARGET, nextCorner: null },
      null,
      'RED',
      'Nguyễn Văn A',
      true,
    );
    expect(result).toEqual({
      nextCornerValue: null,
      notices: [
        {
          text: 'Đây là trận chung kết: kết quả chung cuộc đã được ghi.',
          tone: 'info',
        },
        { text: RELOAD_WARNING, tone: 'warn' },
      ],
    });
  });

  it('vòng tròn (không có trận kế): chỉ nhắc trọng tài tải lại', () => {
    const result = planResultChanges(
      { ...TARGET, nextCorner: null },
      null,
      'BLUE',
      'Trần Văn B',
      false,
    );
    expect(result).toEqual({
      nextCornerValue: null,
      notices: [{ text: RELOAD_WARNING, tone: 'warn' }],
    });
  });
});
