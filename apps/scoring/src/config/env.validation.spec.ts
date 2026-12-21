import { validateEnv } from './env.validation';

const VALID = {
  MONGO_URL: 'mongodb://u:p@127.0.0.1:27019/scoring_db',
  JWKS_URL: 'http://localhost:3001/api/.well-known/jwks.json',
  RABBITMQ_URL: 'amqp://u:p@127.0.0.1:5672/dev',
  VENUE_API_KEY: 'k'.repeat(32),
};

describe('validateEnv', () => {
  it('S1_CIRCUIT_BREAKER mặc định true, nhận "false", từ chối chữ khác', () => {
    expect(validateEnv(VALID).S1_CIRCUIT_BREAKER).toBe(true);
    expect(
      validateEnv({ ...VALID, S1_CIRCUIT_BREAKER: 'false' }).S1_CIRCUIT_BREAKER,
    ).toBe(false);
    expect(() => validateEnv({ ...VALID, S1_CIRCUIT_BREAKER: 'off' })).toThrow(
      'S1_CIRCUIT_BREAKER',
    );
  });

  it('mặc định PORT 3005, COMPETITION_TCP_HOST 127.0.0.1, COMPETITION_TCP_PORT 4002; cổng dạng chuỗi thành số', () => {
    const env = validateEnv(VALID);
    expect(env.PORT).toBe(3005);
    expect(env.COMPETITION_TCP_HOST).toBe('127.0.0.1');
    expect(env.COMPETITION_TCP_PORT).toBe(4002);
    expect(
      validateEnv({ ...VALID, COMPETITION_TCP_PORT: '4100' })
        .COMPETITION_TCP_PORT,
    ).toBe(4100);
  });

  it('thiếu biến thì báo tên mọi biến thiếu trong một lần', () => {
    // Gọi validateEnv với env rỗng, để các lần expect cùng kiểm một lỗi.
    const validateEmptyEnv = () => validateEnv({});
    expect(validateEmptyEnv).toThrow('MONGO_URL');
    expect(validateEmptyEnv).toThrow('JWKS_URL');
    expect(validateEmptyEnv).toThrow('RABBITMQ_URL');
    expect(validateEmptyEnv).toThrow('VENUE_API_KEY');
  });

  it('VENUE_API_KEY ngắn hơn 32 ký tự → lỗi', () => {
    expect(() =>
      validateEnv({ ...VALID, VENUE_API_KEY: 'k'.repeat(31) }),
    ).toThrow('VENUE_API_KEY');
  });

  it('RABBITMQ_URL sai dạng thì lỗi không chứa mật khẩu', () => {
    const validateHttpUrl = () =>
      validateEnv({ ...VALID, RABBITMQ_URL: 'http://u:secret@host' });
    expect(validateHttpUrl).toThrow('RABBITMQ_URL');
    expect(validateHttpUrl).not.toThrow('secret');
  });

  it('COMPETITION_TCP_HOST nhận tên service trong Docker, từ chối chuỗi có dấu cách', () => {
    expect(
      validateEnv({ ...VALID, COMPETITION_TCP_HOST: 'competition' })
        .COMPETITION_TCP_HOST,
    ).toBe('competition');
    expect(() =>
      validateEnv({ ...VALID, COMPETITION_TCP_HOST: 'a b' }),
    ).toThrow('COMPETITION_TCP_HOST');
  });
});
