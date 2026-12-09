import { ageOn, categoryMedals } from './athlete-profiles.service';
import type { IMedalMatch } from './types/athlete-profiles.types';

// Trận đã xong: `red` thắng `blue` khi winner = 'RED'.
const match = (
  id: number,
  roundNumber: number,
  red: number | null,
  blue: number | null,
  winCorner: 'RED' | 'BLUE' | null,
  status: IMedalMatch['status'] = 'FINISHED',
): IMedalMatch => ({
  id,
  roundNumber,
  status,
  winCorner,
  resultType: winCorner ? 'DECISION' : null,
  redRegistrationId: red,
  blueRegistrationId: blue,
});

describe('categoryMedals — loại trực tiếp', () => {
  it('vàng, bạc theo chung kết; hai đồng cho người thua bán kết', () => {
    const medals = categoryMedals(
      [
        match(1, 1, 11, 12, 'RED'),
        match(2, 1, 13, 14, 'BLUE'),
        match(3, 2, 11, 14, 'BLUE'),
      ],
      'SINGLE_ELIMINATION',
    );
    expect(Object.fromEntries(medals)).toEqual({
      14: 'GOLD',
      11: 'SILVER',
      12: 'BRONZE',
      13: 'BRONZE',
    });
  });

  it('chung kết chưa đấu thì chưa có vàng, bạc', () => {
    const medals = categoryMedals(
      [match(1, 1, 11, 12, 'RED'), match(3, 2, 11, null, null, 'SCHEDULED')],
      'SINGLE_ELIMINATION',
    );
    expect(Object.fromEntries(medals)).toEqual({ 12: 'BRONZE' });
  });
});

describe('categoryMedals — vòng tròn', () => {
  it('xếp theo số trận thắng khi mọi trận đã xong', () => {
    const medals = categoryMedals(
      [
        match(1, 1, 1, 2, 'RED'),
        match(2, 2, 1, 3, 'RED'),
        match(3, 3, 2, 3, 'BLUE'),
      ],
      'ROUND_ROBIN',
    );
    expect(Object.fromEntries(medals)).toEqual({
      1: 'GOLD',
      3: 'SILVER',
      2: 'BRONZE',
    });
  });

  it('còn trận chưa xong thì chưa trao', () => {
    const medals = categoryMedals(
      [match(1, 1, 1, 2, 'RED'), match(2, 2, 1, 3, null, 'SCHEDULED')],
      'ROUND_ROBIN',
    );
    expect(medals.size).toBe(0);
  });
});

describe('ageOn', () => {
  it('trừ một tuổi khi chưa tới sinh nhật trong năm', () => {
    expect(ageOn('2000-12-10', '2026-12-09')).toBe(25);
    expect(ageOn('2000-12-09', '2026-12-09')).toBe(26);
    expect(ageOn(null, '2026-12-09')).toBeNull();
  });
});
