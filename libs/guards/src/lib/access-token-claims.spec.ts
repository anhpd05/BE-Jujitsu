import type { JWTPayload } from 'jose';
import { parseAccessTokenPayload } from './access-token-claims';

// Payload hợp lệ của một admin; từng test đổi một claim để thấy hàm từ chối.
const VALID_PAYLOAD: JWTPayload = {
  sub: 'admin-1',
  type: 'admin',
  sid: 'sid-1',
  roles: ['ADMIN'],
  perms: [{ method: 'GET', path: '/admin/users' }],
  iss: 'identity',
  aud: 'vijj-api',
  iat: 1_700_000_000,
  exp: 1_700_000_900,
};

describe('parseAccessTokenPayload', () => {
  it('payload hợp lệ → trả đủ trường', () => {
    expect(parseAccessTokenPayload(VALID_PAYLOAD)).toEqual(VALID_PAYLOAD);
  });

  it('role tùy biến (mã lạ nhưng đúng độ dài) → được nhận', () => {
    const payload = { ...VALID_PAYLOAD, roles: ['CAN_DO'] };
    expect(parseAccessTokenPayload(payload).roles).toEqual(['CAN_DO']);
  });

  it.each([
    ['roles là chuỗi', { roles: 'XSUPER_ADMIN' }],
    ['roles có mã rỗng', { roles: [''] }],
    ['roles có mã dài quá 32 ký tự', { roles: ['A'.repeat(33)] }],
    ['perms thiếu path', { perms: [{ method: 'GET' }] }],
    ['type lạ', { type: 'robot' }],
    ['sid không phải chuỗi', { sid: 42 }],
  ])('%s → ném lỗi', (_name, change) => {
    expect(() =>
      parseAccessTokenPayload({ ...VALID_PAYLOAD, ...change }),
    ).toThrow();
  });
});
