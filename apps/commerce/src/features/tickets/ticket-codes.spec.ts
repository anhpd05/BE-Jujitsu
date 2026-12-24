import {
  generateTicketCode,
  isTicketOrderCode,
  resolveSeats,
} from './ticket-codes';

describe('resolveSeats', () => {
  it('khu có số ghế: nhận ghế có thật, trả theo thứ tự', () => {
    expect(resolveSeats(2, { seats: ['B8', 'A1'] })).toEqual(['A1', 'B8']);
  });

  it.each([
    ['ghế ngoài khu', ['C1']],
    ['số ghế quá lớn', ['A9']],
    ['số ghế 0', ['A0']],
    ['viết lạ để lách trùng ghế', ['A01']],
    ['trùng ghế', ['A1', 'A1']],
    ['quá 4 ghế', ['A1', 'A2', 'A3', 'A4', 'A5']],
    ['không chọn ghế', []],
    ['chuỗi rỗng', ['']],
  ])('khu có số ghế: từ chối %s', (_name, seats) => {
    expect(resolveSeats(2, { seats })).toBeNull();
  });

  it('khu tự do: nhận số lượng 1–6, không nhận mã ghế', () => {
    expect(resolveSeats(0, { quantity: 2 })).toEqual([null, null]);
    expect(resolveSeats(0, { quantity: 0 })).toBeNull();
    expect(resolveSeats(0, { quantity: 7 })).toBeNull();
    expect(resolveSeats(0, { seats: ['A1'] })).toBeNull();
    expect(resolveSeats(2, { quantity: 1 })).toBeNull();
  });
});

it('mã vé đủ dài, không trùng; mã đơn vé phân biệt với mã đơn hàng', () => {
  expect(generateTicketCode()).toMatch(/^VJ-[A-HJ-NP-Z2-9]{16}$/);
  expect(generateTicketCode()).not.toBe(generateTicketCode());
  expect(isTicketOrderCode('VE261222ABCDEFGH')).toBe(true);
  expect(isTicketOrderCode('DH261222ABCDEFGH')).toBe(false);
});
