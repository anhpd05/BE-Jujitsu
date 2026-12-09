import { validateGatewayEnv } from './env.validation';

const VALID = {
  PORT: '3100',
  IDENTITY_URL: 'http://identity:3001',
  COMPETITION_URL: 'http://localhost:3002',
  COMMERCE_URL: 'http://localhost:3004',
  SCORING_URL: 'http://localhost:3005',
  JWKS_URL: 'http://identity:3001/api/.well-known/jwks.json',
  CORS_ORIGINS: 'https://anhpddev.com, http://localhost:3000',
  TRUST_PROXY_HOPS: '1',
};

describe('validateGatewayEnv', () => {
  it('env hợp lệ → số đã ép kiểu, CORS_ORIGINS thành mảng', () => {
    const env = validateGatewayEnv(VALID);
    expect(env.PORT).toBe(3100);
    expect(env.TRUST_PROXY_HOPS).toBe(1);
    expect(env.CORS_ORIGINS).toEqual([
      'https://anhpddev.com',
      'http://localhost:3000',
    ]);
  });

  it.each(['IDENTITY_URL', 'SCORING_URL'] as const)(
    'thiếu %s → lỗi ghi tên biến',
    (variable) => {
      const withoutVariable: Partial<typeof VALID> = { ...VALID };
      delete withoutVariable[variable];
      expect(() => validateGatewayEnv(withoutVariable)).toThrow(variable);
    },
  );

  it.each([
    [
      'origin có / cuối',
      { CORS_ORIGINS: 'https://anhpddev.com/' },
      'CORS_ORIGINS',
    ],
    [
      'TRUST_PROXY_HOPS không phải số',
      { TRUST_PROXY_HOPS: 'abc' },
      'TRUST_PROXY_HOPS',
    ],
    ['TRUST_PROXY_HOPS âm', { TRUST_PROXY_HOPS: '-1' }, 'TRUST_PROXY_HOPS'],
    [
      'TRUST_PROXY_HOPS để trống',
      { TRUST_PROXY_HOPS: ' ' },
      'TRUST_PROXY_HOPS',
    ],
    [
      'JWKS_URL không có giao thức',
      { JWKS_URL: 'identity:3001/jwks' },
      'JWKS_URL',
    ],
  ])('%s → bị từ chối', (_name, change, variable) => {
    expect(() => validateGatewayEnv({ ...VALID, ...change })).toThrow(variable);
  });
});
