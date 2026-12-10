import {
  applyScoreUpdate,
  approveRound,
  computeDerived,
  nextScoringRound,
  parseScoreEdit,
  parseScoreUpdate,
  reopenSheet,
  roundCommand,
  submitSheet,
} from './scores.service';
import { defaultSheet, newMatchRecords } from './matches.utils';
import type { IDayPackageMatch } from '@org/messaging/scoring-competition.contract';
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
    expect(
      parseScoreUpdate({ matchId: 21, round: 1, red_takedown: 3 }),
    ).toEqual({
      matchId: 21,
      round: 1,
      field: 'red_takedown',
      value: 3,
    });
    expect(
      parseScoreUpdate({ matchId: 21, round: 1, blue_finish_type: 'SUB' }),
    ).toEqual({
      matchId: 21,
      round: 1,
      field: 'blue_finish_type',
      value: 'SUB',
    });
    // Thiếu trận: không biết phiếu thuộc trận nào thì không ghi.
    expect(parseScoreUpdate({ round: 1, red_takedown: 3 })).toBeNull();
    expect(
      parseScoreUpdate({ matchId: 21, round: 1, red_warning: 4 }),
    ).toBeNull();
    expect(
      parseScoreUpdate({ matchId: 21, round: 1, red_takedown: -1 }),
    ).toBeNull();
    // Số đếm tối đa 99 để điểm kỹ thuật gửi writer không vượt 999.
    expect(
      parseScoreUpdate({ matchId: 21, round: 1, red_plus_2point: 99 }),
    ).not.toBeNull();
    expect(
      parseScoreUpdate({ matchId: 21, round: 1, red_plus_2point: 100 }),
    ).toBeNull();
    expect(
      parseScoreUpdate({ matchId: 21, round: 1, red_finish_type: 'DQ' }),
    ).toBeNull();
    // Trường tính sẵn và trạng thái phiếu không ghi trực tiếp được.
    expect(
      parseScoreUpdate({ matchId: 21, round: 1, red_winning_score: 10 }),
    ).toBeNull();
    expect(
      parseScoreUpdate({ matchId: 21, round: 1, red_finishes: 2 }),
    ).toBeNull();
    expect(
      parseScoreUpdate({
        matchId: 21,
        round: 1,
        red_takedown: 1,
        red_striking: 1,
      }),
    ).toBeNull();
  });
});

describe('applyScoreUpdate', () => {
  it('ghi trường và tính lại 4 trường tính sẵn', () => {
    expect(
      applyScoreUpdate(sheet(), {
        matchId: 21,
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
      matchId: 21,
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
        matchId: 21,
        round: 1,
        field: 'red_finish_type',
        value: '',
      }),
    ).toMatchObject({ changes: { red_finish_type: '', red_finishes: '0' } });
  });

  it('ghi finishes 0 | 1 trực tiếp như MMA; finishes = 0 bỏ luôn loại kết thúc', () => {
    expect(
      applyScoreUpdate(sheet({ red_finish_type: 'KO', red_finishes: '1' }), {
        matchId: 21,
        round: 1,
        field: 'red_finishes',
        value: 0,
      }),
    ).toMatchObject({ changes: { red_finishes: '0', red_finish_type: '' } });
  });

  it('phiếu đã nộp hoặc đã duyệt không sửa được', () => {
    const update = { matchId: 21, round: 1, field: 'red_takedown', value: 1 };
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

  it('mở lại giữ submitted_at như MMA (để bàn duyệt thì nộp thay)', () => {
    expect(
      reopenSheet(sheet({ submitted: 'true', submitted_at: '5' })),
    ).toEqual({ changes: { submitted: 'false' } });
  });
});

describe('approveRound (duyệt cả hiệp như MMA)', () => {
  const seat = (position: number) => ({
    judgeId: `ju_${position}`,
    position,
    pin: '1',
    name: position === 1 ? 'An' : '',
  });

  it('đã nộp → duyệt; nộp rồi mở lại → nộp thay rồi duyệt; chưa nộp → bỏ qua', () => {
    const result = approveRound(
      1,
      [
        {
          seat: seat(1),
          sheet: sheet({ submitted: 'true', red_winning_score: '9' }),
        },
        {
          seat: seat(2),
          sheet: sheet({ submitted: 'false', submitted_at: '5' }),
        },
        { seat: seat(3), sheet: sheet() },
      ],
      100,
    );
    expect(result.approved.map((a) => [a.seat.position, a.changes])).toEqual([
      [1, { approved: 'true', approved_at: '100' }],
      [
        2,
        {
          approved: 'true',
          approved_at: '100',
          submitted: 'true',
          submitted_at: '100',
        },
      ],
    ]);
    expect(result.skipped.map((s) => s.seat.position)).toEqual([3]);
    expect(result.live).toMatchObject({
      round: 1,
      isPublic: false,
      confirmed: false,
      judges: {
        ju_1: {
          position: 1,
          name: 'An',
          red_winning_score: '9',
          approved_at: '100',
        },
        ju_2: { position: 2, name: 'Giám định J2' },
      },
      skipped: { ju_3: { position: 3 } },
    });
    // Chỉ chép trường điểm, không chép cờ nộp / duyệt của phiếu.
    expect(result.live.judges.ju_1.submitted).toBeUndefined();
  });
});

describe('nextScoringRound (resolveNextRound của MMA)', () => {
  const detail = (has_ot: boolean) => ({
    ...newMatchRecords(
      { round_count: 2, round_seconds: 180 } as IDayPackageMatch,
      new Date(),
      'open-a',
    ).detail,
    has_ot,
  });

  it('hiệp chính chưa cuối → hiệp sau; hiệp cuối giữ; hiệp phụ giữ', () => {
    expect(nextScoringRound(1, detail(false))).toBe(2);
    expect(nextScoringRound(2, detail(false))).toBe(2);
    expect(nextScoringRound(3, detail(true))).toBe(3);
  });
});

describe('roundCommand', () => {
  it('body đúng SaveRoundDto: mọi ghế xếp theo ghế, ghế bỏ qua có skipped, trường theo CornerSheetDto', () => {
    const command = roundCommand('open-a', 21, {
      round: 1,
      isPublic: false,
      confirmed: false,
      judges: {
        ju_2: {
          position: 2,
          name: 'Bình',
          ...computeDerived(sheet({ red_plus_2point: '1', red_takedown: '2' })),
          red_plus_2point: '1',
          red_takedown: '2',
          red_warning: '1',
          red_finishes: '1',
        },
      },
      skipped: { ju_1: { position: 1, name: 'An' } },
    });
    expect(command).toEqual({
      kind: 'round',
      matchId: 21,
      round: 1,
      body: {
        openId: 'open-a',
        judges: [
          expect.objectContaining({ seat: 'J1', name: 'An', skipped: true }),
          {
            seat: 'J2',
            name: 'Bình',
            skipped: false,
            red: {
              out_of_bound: 0,
              minus_point: 0,
              plus_2point: 1,
              takedown: 2,
              striking: 0,
              finishes: 1,
              warning: 1,
              technical: 4,
              winning: 10,
            },
            blue: expect.objectContaining({ technical: 0, winning: 9 }),
          },
        ],
      },
    });
  });
});

describe('parseScoreEdit', () => {
  it('cần round, ghế 1–3 và ít nhất một góc là số nguyên 0–999', () => {
    expect(
      parseScoreEdit({ round: 1, position: 2, red_winning_score: 8 }),
    ).toEqual({ round: 1, position: 2, red: 8, blue: undefined });
    expect(parseScoreEdit({ round: 1, position: 2 })).toBeNull();
    expect(
      parseScoreEdit({ round: 1, position: 4, red_winning_score: 8 }),
    ).toBeNull();
    expect(
      parseScoreEdit({ round: 1, position: 2, blue_winning_score: -1 }),
    ).toBeNull();
    expect(
      parseScoreEdit({ round: 1, position: 2, blue_winning_score: 8.5 }),
    ).toBeNull();
  });
});
