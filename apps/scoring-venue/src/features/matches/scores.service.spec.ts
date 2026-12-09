import {
  applyScoreUpdate,
  computeDerived,
  parseScoreUpdate,
  reopenSheet,
  submitSheet,
} from './scores.service';
import { defaultSheet } from './matches.utils';
import type { ScoreSheet } from './types/matches.types';

const sheet = (fields: ScoreSheet = {}): ScoreSheet => ({
  ...defaultSheet(),
  ...fields,
});

describe('computeDerived (luật MMA)', () => {
  it('chênh điểm kỹ thuật 0 / ≤10 / ≤20 / >20 → điểm thua 10 / 9 / 8 / 7', () => {
    const loser = (takedown: number) =>
      computeDerived(sheet({ red_takedown: String(takedown) }))
        .blue_winning_score;
    expect(loser(0)).toBe('10');
    expect(loser(10)).toBe('9');
    expect(loser(11)).toBe('8');
    expect(loser(21)).toBe('7');
  });

  it('technical = plus_2point*2 + takedown + striking; trừ điểm trừ vào điểm thắng', () => {
    expect(
      computeDerived(
        sheet({
          red_plus_2point: '1',
          red_takedown: '2',
          red_striking: '3',
          red_minus_point: '1',
        }),
      ),
    ).toEqual({
      red_technical_score: '7',
      blue_technical_score: '0',
      red_winning_score: '9',
      blue_winning_score: '9',
    });
  });

  it('ra biên ≥ 3 hoặc trừ điểm ≥ 2 → điểm thắng 0', () => {
    expect(
      computeDerived(sheet({ red_out_of_bound: '3' })).red_winning_score,
    ).toBe('0');
    expect(
      computeDerived(sheet({ blue_minus_point: '2' })).blue_winning_score,
    ).toBe('0');
  });
});

describe('parseScoreUpdate', () => {
  it('đúng một trường điểm, số nguyên ≥ 0; cảnh cáo ≤ 3; finish_type KO | TKO | SUB | rỗng', () => {
    expect(parseScoreUpdate({ round: 1, red_takedown: 3 })).toEqual({
      round: 1,
      field: 'red_takedown',
      value: 3,
    });
    expect(parseScoreUpdate({ round: 1, blue_finish_type: 'SUB' })).toEqual({
      round: 1,
      field: 'blue_finish_type',
      value: 'SUB',
    });
    expect(parseScoreUpdate({ round: 1, red_warning: 4 })).toBeNull();
    expect(parseScoreUpdate({ round: 1, red_takedown: -1 })).toBeNull();
    expect(parseScoreUpdate({ round: 1, red_finish_type: 'DQ' })).toBeNull();
    // Trường tính sẵn và trạng thái phiếu không ghi trực tiếp được.
    expect(parseScoreUpdate({ round: 1, red_winning_score: 10 })).toBeNull();
    expect(parseScoreUpdate({ round: 1, red_finishes: 2 })).toBeNull();
    expect(
      parseScoreUpdate({ round: 1, red_takedown: 1, red_striking: 1 }),
    ).toBeNull();
  });
});

describe('applyScoreUpdate', () => {
  it('ghi trường và tính lại 4 trường tính sẵn', () => {
    expect(
      applyScoreUpdate(sheet(), {
        round: 1,
        field: 'red_striking',
        value: 2,
      }),
    ).toEqual({
      changes: {
        red_striking: '2',
        red_technical_score: '2',
        blue_technical_score: '0',
        red_winning_score: '10',
        blue_winning_score: '9',
      },
    });
  });

  it('chọn kết thúc sớm một góc: finishes = 1, góc kia bỏ chọn; chọn rỗng thì finishes = 0', () => {
    const chosen = applyScoreUpdate(sheet({ blue_finish_type: 'KO' }), {
      round: 1,
      field: 'red_finish_type',
      value: 'TKO',
    });
    expect(chosen).toMatchObject({
      changes: {
        red_finish_type: 'TKO',
        red_finishes: '1',
        blue_finish_type: '',
        blue_finishes: '0',
      },
    });
    expect(
      applyScoreUpdate(sheet({ red_finish_type: 'TKO', red_finishes: '1' }), {
        round: 1,
        field: 'red_finish_type',
        value: '',
      }),
    ).toMatchObject({ changes: { red_finish_type: '', red_finishes: '0' } });
  });

  it('ghi finishes 0 | 1 trực tiếp như MMA; finishes = 0 bỏ luôn loại kết thúc', () => {
    expect(
      applyScoreUpdate(sheet({ red_finish_type: 'KO', red_finishes: '1' }), {
        round: 1,
        field: 'red_finishes',
        value: 0,
      }),
    ).toMatchObject({ changes: { red_finishes: '0', red_finish_type: '' } });
  });

  it('phiếu đã nộp hoặc đã duyệt không sửa được', () => {
    const update = { round: 1, field: 'red_takedown', value: 1 };
    expect(applyScoreUpdate(sheet({ submitted: 'true' }), update)).toEqual({
      reject: 'SHEET_SUBMITTED',
    });
    expect(applyScoreUpdate(sheet({ approved: 'true' }), update)).toEqual({
      reject: 'SHEET_APPROVED',
    });
  });
});

describe('nộp / mở lại phiếu', () => {
  it('nộp lần hai chỉ xác nhận lại; mở lại chỉ khi đã nộp và chưa duyệt', () => {
    expect(submitSheet(sheet(), 5)).toEqual({
      changes: { submitted: 'true', submitted_at: '5' },
    });
    expect(submitSheet(sheet({ submitted: 'true' }), 6)).toEqual({
      changes: null,
    });
    expect(reopenSheet(sheet())).toEqual({ reject: 'SHEET_NOT_SUBMITTED' });
    expect(reopenSheet(sheet({ submitted: 'true', approved: 'true' }))).toEqual(
      { reject: 'SHEET_APPROVED' },
    );
  });
});
