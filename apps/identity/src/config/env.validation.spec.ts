import { validateEnv } from './env.validation';

const URL = 'postgresql://u:p@127.0.0.1:5432/identity_db';

describe('validateEnv', () => {
  it('nhận env hợp lệ và đổi PORT sang số', () => {
    expect(validateEnv({ DATABASE_URL: URL, PORT: '4001' })).toEqual({
      DATABASE_URL: URL,
      PORT: 4001,
    });
  });

  it('dùng cổng 3001 khi không đặt PORT', () => {
    expect(validateEnv({ DATABASE_URL: URL }).PORT).toBe(3001);
  });

  it('dừng khởi động khi thiếu DATABASE_URL', () => {
    expect(() => validateEnv({})).toThrow('Thiếu DATABASE_URL');
  });

  it('từ chối chuỗi kết nối không phải Postgres và không in mật khẩu ra lỗi', () => {
    const run = () => validateEnv({ DATABASE_URL: 'mongodb://u:secret@host/db' });
    expect(run).toThrow('postgresql://');
    expect(run).not.toThrow('secret');
  });

  it('báo mọi lỗi trong một lần', () => {
    const run = () => validateEnv({ PORT: 'abc' });
    expect(run).toThrow('Thiếu DATABASE_URL');
    expect(run).toThrow('PORT không hợp lệ: abc');
  });
});
