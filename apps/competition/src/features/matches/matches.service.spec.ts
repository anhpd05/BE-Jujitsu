import { ConflictException } from '@nestjs/common';
import {
  decideScoringResult,
  planMatchAbort,
  planMatchStart,
  planResultChanges,
} from './matches.service';
import type {
  INextMatchState,
  IOpeningTarget,
  IRecordResultInput,
  IResultTarget,
  IScoringResultTarget,
} from './types/matches.types';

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

// Trận mặc định khi test lệnh bắt đầu / hủy: chờ đấu, đủ hai góc, đã có trong lịch công bố (sàn 3), chưa có mã.
function target(overrides: Partial<IOpeningTarget> = {}): IOpeningTarget {
  return {
    status: 'SCHEDULED',
    openId: null,
    redRegistrationId: 1,
    blueRegistrationId: 2,
    slotId: 3,
    ...overrides,
  };
}

describe('planMatchStart', () => {
  it('trận chờ đấu đủ điều kiện: chuyển sang đang đấu', () => {
    expect(planMatchStart(target(), 'open-a')).toBe(true);
  });

  it('đang đấu cùng mã (sân gửi lại lệnh): không ghi gì', () => {
    expect(
      planMatchStart(
        target({ status: 'FIGHTING', openId: 'open-a' }),
        'open-a',
      ),
    ).toBe(false);
  });

  it('đang đấu mã khác (laptop sân mở lại): lưu mã mới', () => {
    expect(
      planMatchStart(
        target({ status: 'FIGHTING', openId: 'open-a' }),
        'open-b',
      ),
    ).toBe(true);
  });

  it('trận đã xong: không quay lại đang đấu', () => {
    expect(planMatchStart(target({ status: 'FINISHED' }), 'open-a')).toBe(
      false,
    );
  });

  it('trận đã xong dù không còn trong lịch công bố: vẫn chỉ bỏ qua, không báo lỗi', () => {
    expect(
      planMatchStart(target({ status: 'FINISHED', slotId: null }), 'open-a'),
    ).toBe(false);
  });

  it('trận BYE (miễn đấu) → 409 MATCH_IS_BYE', () => {
    expect(() => planMatchStart(target({ status: 'BYE' }), 'open-a')).toThrow(
      new ConflictException('MATCH_IS_BYE'),
    );
  });

  it('trận chờ đấu chưa có trong lịch công bố → 409 MATCH_NOT_PUBLISHED', () => {
    expect(() => planMatchStart(target({ slotId: null }), 'open-a')).toThrow(
      new ConflictException('MATCH_NOT_PUBLISHED'),
    );
  });

  it('trận chờ đấu thiếu người góc xanh → 409 MATCH_NOT_READY', () => {
    expect(() =>
      planMatchStart(target({ blueRegistrationId: null }), 'open-a'),
    ).toThrow(new ConflictException('MATCH_NOT_READY'));
  });
});

describe('planMatchAbort', () => {
  it('đang đấu, mã khớp: về chờ đấu', () => {
    expect(
      planMatchAbort(
        target({ status: 'FIGHTING', openId: 'open-a' }),
        'open-a',
      ),
    ).toBe(true);
  });

  it('đang đấu, mã khác (lệnh cũ tới muộn): giữ nguyên', () => {
    expect(
      planMatchAbort(
        target({ status: 'FIGHTING', openId: 'open-b' }),
        'open-a',
      ),
    ).toBe(false);
  });

  it('trận chờ đấu: không có gì để hủy', () => {
    expect(planMatchAbort(target(), 'open-a')).toBe(false);
  });

  it('trận đã xong: không quay lại chờ đấu', () => {
    expect(
      planMatchAbort(
        target({ status: 'FINISHED', openId: 'open-a' }),
        'open-a',
      ),
    ).toBe(false);
  });
});

// Kết quả sân gửi tới khi test E1: đỏ thắng bằng khóa tay ở hiệp 2, phút 1:45.
const INCOMING: IRecordResultInput = {
  winCorner: 'RED',
  resultType: 'SUBMISSION',
  finishRound: 2,
  finishTime: '1:45',
  description: 'Khóa tay',
};

// Trận đang lưu đúng kết quả INCOMING (đã xong); ghi đè từng trường để tạo ca khác.
function stored(
  overrides: Partial<IScoringResultTarget> = {},
): IScoringResultTarget {
  return {
    status: 'FINISHED',
    winCorner: 'RED',
    resultType: 'SUBMISSION',
    finishRound: 2,
    finishTime: '1:45',
    winMethodDesc: 'Khóa tay',
    ...overrides,
  };
}

describe('decideScoringResult', () => {
  it('trận đã xong với đúng kết quả này (sân gửi lại tin): bỏ qua', () => {
    expect(decideScoringResult(stored(), INCOMING)).toBe('duplicate');
  });

  it('trận đã xong nhưng khác góc thắng (BTC nhập tay khác sân): ghi đè', () => {
    expect(decideScoringResult(stored({ winCorner: 'BLUE' }), INCOMING)).toBe(
      'apply',
    );
  });

  it('trận đã xong, chỉ khác thời điểm kết thúc: vẫn ghi', () => {
    expect(decideScoringResult(stored({ finishTime: '1:46' }), INCOMING)).toBe(
      'apply',
    );
  });

  it('trận đang đấu: ghi kết quả', () => {
    expect(
      decideScoringResult(
        stored({
          status: 'FIGHTING',
          winCorner: null,
          resultType: null,
          finishRound: null,
          finishTime: null,
          winMethodDesc: null,
        }),
        INCOMING,
      ),
    ).toBe('apply');
  });

  it('trận chờ đấu mà trường kết quả trùng (dữ liệu sót lại): vẫn ghi vì chưa xong', () => {
    expect(decideScoringResult(stored({ status: 'SCHEDULED' }), INCOMING)).toBe(
      'apply',
    );
  });
});
