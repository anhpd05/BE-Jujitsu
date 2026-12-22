import { randomInt } from 'node:crypto';
import {
  ORDER_CODE_ALPHABET,
  TICKET_CODE_PREFIX,
  TICKET_CODE_RANDOM_LENGTH,
  TICKET_MAX_GENERAL_PER_ORDER,
  TICKET_MAX_SEATED_PER_ORDER,
  TICKET_ORDER_CODE_PREFIX,
  TICKET_SEATS_PER_ROW,
} from '../../common/constants';

// Mã đơn này là đơn vé (VE…) hay đơn hàng (DH…).
export function isTicketOrderCode(code: string): boolean {
  return code.startsWith(TICKET_ORDER_CODE_PREFIX);
}

// Mã vé ngẫu nhiên dạng VJ-XXXXXXXXXXXXXXXX để in vào QR.
export function generateTicketCode(): string {
  let random = '';
  for (let i = 0; i < TICKET_CODE_RANDOM_LENGTH; i += 1) {
    random += ORDER_CODE_ALPHABET[randomInt(ORDER_CODE_ALPHABET.length)];
  }
  return `${TICKET_CODE_PREFIX}${random}`;
}

// Tên các hàng ghế của khu: 2 hàng → ['A', 'B'].
export function seatRowLabels(seatRows: number): string[] {
  return Array.from({ length: seatRows }, (_, index) =>
    String.fromCharCode(65 + index),
  );
}

// Các chỗ của đơn theo lựa chọn của fan: khu có số ghế trả mã ghế, khu tự do trả null cho mỗi vé.
// Chọn sai loại, trùng ghế, ghế không có trong khu, quá số vé một đơn thì trả null.
export function resolveSeats(
  seatRows: number,
  selection: { seats?: string[]; quantity?: number },
): (string | null)[] | null {
  const { seats, quantity } = selection;
  if (seatRows === 0) {
    if (seats !== undefined || quantity === undefined) return null;
    if (quantity < 1 || quantity > TICKET_MAX_GENERAL_PER_ORDER) return null;
    return Array.from({ length: quantity }, () => null);
  }
  if (quantity !== undefined || !seats || seats.length === 0) return null;
  if (seats.length > TICKET_MAX_SEATED_PER_ORDER) return null;
  if (new Set(seats).size !== seats.length) return null;
  const rows = seatRowLabels(seatRows);
  const allExist = seats.every((seat) => {
    const number = Number(seat.slice(1));
    return (
      rows.includes(seat[0]) &&
      seat === `${seat[0]}${number}` &&
      Number.isInteger(number) &&
      number >= 1 &&
      number <= TICKET_SEATS_PER_ROW
    );
  });
  return allExist ? [...seats].sort() : null;
}
