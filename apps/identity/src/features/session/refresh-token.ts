// Refresh token: ses_<32 hex>.<đời>.<nonce>.<chữ ký>
//   đời = 0 lúc đăng nhập, +1 mỗi lần đổi token; nonce đổi mỗi lần đổi token; chữ ký = HMAC chống sửa/giả token.
// Redis không lưu token: chỉ lưu đời + nonce hiện tại; token đúng khi chữ ký đúng và đời, nonce khớp Redis.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AccountType } from '@org/guards/auth.model';

export interface IRefreshTokenParts {
  sid: string;
  gen: number;
  nonce: string;
}

export interface IParsedRefreshToken extends IRefreshTokenParts {
  signature: string;
}

// Chủ của phiên. Không nằm trong chuỗi token nhưng được ký kèm: đem token sang phiên của người khác là chữ ký sai.
export interface ISessionOwner {
  type: AccountType;
  accountId: string;
  expiresAt: number;
}

const MAX_GEN = 4294967295; // giới hạn định dạng: đời là số nguyên 32 bit không dấu

// Sinh chuỗi ngẫu nhiên (nonce) mới cho refresh token, dùng 1 lần cho mỗi đời token.
export function createNonce(): string {
  return randomBytes(16).toString('base64url'); // 22 ký tự
}

// Tính chữ ký HMAC (base64url) cho token từ các phần của token và chủ phiên; cùng đầu vào + cùng khóa luôn ra cùng chữ ký.
function signRefreshToken(
  hmacKey: Buffer,
  parts: IRefreshTokenParts,
  owner: ISessionOwner,
): string {
  const signedText = `identity-rt-v1|${parts.sid}|${parts.gen}|${parts.nonce}|${owner.type}|${owner.accountId}|${owner.expiresAt}`;
  return createHmac('sha256', hmacKey).update(signedText).digest('base64url'); // 43 ký tự
}

// Ghép sid, đời, nonce và chữ ký thành chuỗi refresh token gửi cho client.
export function buildRefreshToken(
  hmacKey: Buffer,
  parts: IRefreshTokenParts,
  owner: ISessionOwner,
): string {
  const signature = signRefreshToken(hmacKey, parts, owner);
  return `${parts.sid}.${parts.gen}.${parts.nonce}.${signature}`;
}

// Chỉ kiểm định dạng; đúng định dạng chưa có nghĩa token hợp lệ (phải verifyRefreshTokenSignature).
export function parseRefreshToken(token: string): IParsedRefreshToken | null {
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [sid, gen, nonce, signature] = parts;
  if (!/^ses_[0-9a-f]{32}$/.test(sid)) return null;
  if (!/^(0|[1-9]\d{0,9})$/.test(gen) || Number(gen) > MAX_GEN) return null;
  if (!/^[A-Za-z0-9_-]{22}$/.test(nonce)) return null;
  if (!/^[A-Za-z0-9_-]{43}$/.test(signature)) return null;
  return { sid, gen: Number(gen), nonce, signature };
}

// Kiểm chữ ký của token đã parse có khớp với khóa và chủ phiên không; trả true/false, không ném lỗi.
export function verifyRefreshTokenSignature(
  hmacKey: Buffer,
  token: IParsedRefreshToken,
  owner: ISessionOwner,
): boolean {
  const expected = Buffer.from(signRefreshToken(hmacKey, token, owner));
  const actual = Buffer.from(token.signature);
  // timingSafeEqual: so hết các byte, không dừng ở byte sai đầu tiên → không đo thời gian để đoán chữ ký.
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
