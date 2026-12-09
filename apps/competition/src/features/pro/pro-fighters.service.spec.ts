import { baseFromTotal, cardRecord } from './pro-fighters.service';

const bout = (
  redFighterId: number,
  blueFighterId: number,
  winner: 'RED' | 'BLUE' | 'DRAW' | null,
) => ({ redFighterId, blueFighterId, winner });

describe('cardRecord', () => {
  it('đếm thắng, thua, hòa theo góc của võ sĩ; bỏ trận chưa có kết quả và trận không liên quan', () => {
    const bouts = [
      bout(1, 2, 'RED'), // 1 thắng
      bout(3, 1, 'RED'), // 1 thua
      bout(1, 4, 'DRAW'), // 1 hòa
      bout(5, 1, 'BLUE'), // 1 thắng
      bout(1, 6, null), // chưa đấu
      bout(7, 8, 'RED'), // không liên quan
    ];
    expect(cardRecord(1, bouts)).toEqual({ win: 2, loss: 1, draw: 1 });
  });
});

describe('baseFromTotal', () => {
  it('trừ phần thẻ đấu khỏi thành tích tổng', () => {
    expect(
      baseFromTotal(
        { win: 10, loss: 3, draw: 1 },
        { win: 2, loss: 1, draw: 0 },
      ),
    ).toEqual({ win: 8, loss: 2, draw: 1 });
  });

  it('trả null khi tổng thấp hơn số trận đã ghi', () => {
    expect(
      baseFromTotal({ win: 1, loss: 0, draw: 0 }, { win: 2, loss: 0, draw: 0 }),
    ).toBeNull();
  });
});
