import { randomBytes } from 'node:crypto';
import {
  buildRefreshToken,
  createNonce,
  parseRefreshToken,
  verifyRefreshTokenSignature,
  type ISessionOwner,
} from './refresh-token';

const hmacKey = randomBytes(32);
const owner: ISessionOwner = {
  type: 'user',
  accountId: 'us_1',
  expiresAt: 1_800_000_000_000,
};
const sid = `ses_${'a'.repeat(32)}`;
const token = buildRefreshToken(
  hmacKey,
  { sid, gen: 3, nonce: createNonce() },
  owner,
);

describe('refresh token', () => {
  it('build → parse → kiểm chữ ký đúng', () => {
    const parsed = parseRefreshToken(token);
    expect(parsed).toMatchObject({ sid, gen: 3 });
    expect(parsed && verifyRefreshTokenSignature(hmacKey, parsed, owner)).toBe(
      true,
    );
  });

  it('đổi 1 ký tự của chữ ký → sai', () => {
    const last = token.at(-1) === 'A' ? 'B' : 'A';
    const parsed = parseRefreshToken(token.slice(0, -1) + last);
    expect(parsed && verifyRefreshTokenSignature(hmacKey, parsed, owner)).toBe(
      false,
    );
  });

  it.each([
    ['khóa khác', randomBytes(32), owner],
    ['accountId khác', hmacKey, { ...owner, accountId: 'us_2' }],
    ['type khác', hmacKey, { ...owner, type: 'admin' as const }],
    ['expiresAt khác', hmacKey, { ...owner, expiresAt: owner.expiresAt + 1 }],
  ])('%s → sai', (_name, otherKey, otherOwner) => {
    const parsed = parseRefreshToken(token);
    expect(
      parsed && verifyRefreshTokenSignature(otherKey, parsed, otherOwner),
    ).toBe(false);
  });

  it.each([
    ['chuỗi rỗng', ''],
    ['thiếu phần', token.split('.').slice(0, 3).join('.')],
    ['đời âm', token.replace('.3.', '.-1.')],
    ['đời có số 0 đầu', token.replace('.3.', '.03.')],
    ['đời quá lớn', token.replace('.3.', '.4294967296.')],
    ['sai tiền tố sid', token.replace('ses_', 'sez_')],
    ['nonce sai độ dài', token.replace(/\.3\.[^.]+\./, '.3.abc.')],
  ])('%s → parse trả null', (_name, bad) => {
    expect(parseRefreshToken(bad)).toBeNull();
  });
});
