import { databaseEnv } from './database.env';
import { httpEnv } from './http.env';
import { mongoEnv } from './mongo.env';
import { redisEnv } from './redis.env';
import { composeEnv, readPort, readUrl } from './validate-env';

const PG = 'postgresql://user:pass@127.0.0.1:5432/identity_db';
const MONGO = 'mongodb://user:pass@127.0.0.1:27019/scoring_db?authSource=scoring_db&directConnection=true';

describe('composeEnv', () => {
  it('ghép kết quả của các nhóm biến thành một object', () => {
    const validate = composeEnv(httpEnv(3001), databaseEnv, mongoEnv, redisEnv);
    expect(
      validate({ PORT: '4001', DATABASE_URL: PG, MONGO_URL: MONGO, REDIS_URL: 'redis://127.0.0.1:16379', OTHER: 'x' }),
    ).toEqual({ PORT: 4001, DATABASE_URL: PG, MONGO_URL: MONGO, REDIS_URL: 'redis://127.0.0.1:16379' });
  });

  it('báo mọi lỗi của mọi nhóm trong một lần', () => {
    const validate = composeEnv(httpEnv(3001), databaseEnv, redisEnv);
    expect(() => validate({ PORT: 'abc' })).toThrow(/Thiếu DATABASE_URL[\s\S]*Thiếu REDIS_URL/);
    expect(() => validate({ PORT: 'abc' })).toThrow(/PORT không hợp lệ: abc/);
  });
});

describe('readPort', () => {
  const read = (value: unknown) => {
    const errors: string[] = [];
    return { port: readPort({ PORT: value }, 'PORT', 3001, errors), errors };
  };

  it('dùng cổng mặc định khi bỏ trống', () => {
    expect(read(undefined)).toEqual({ port: 3001, errors: [] });
    expect(read('')).toEqual({ port: 3001, errors: [] });
  });

  it('nhận số nguyên thập phân trong 1-65535', () => {
    expect(read('4002')).toEqual({ port: 4002, errors: [] });
  });

  it.each(['abc', '0', '65536', '0x0BB9', '3001.5', '-1'])('từ chối %s', (value) => {
    expect(read(value).errors).toEqual([`PORT không hợp lệ: ${value}`]);
  });
});

describe('readUrl', () => {
  const read = (value: unknown) => {
    const errors: string[] = [];
    return { url: readUrl({ URL: value }, 'URL', ['postgresql://', 'postgres://'], errors), errors };
  };

  it('nhận chuỗi đúng tiền tố', () => {
    expect(read(PG)).toEqual({ url: PG, errors: [] });
    expect(read('postgres://u@h/db').errors).toEqual([]);
  });

  it('báo thiếu khi không đặt hoặc chỉ có khoảng trắng', () => {
    expect(read(undefined).errors).toEqual(['Thiếu URL']);
    expect(read('  ').errors).toEqual(['Thiếu URL']);
  });

  it('từ chối sai tiền tố hoặc chỉ có tiền tố, và không in giá trị (có mật khẩu) ra lỗi', () => {
    const wrong = read('mongodb://u:secret-value@host/db');
    expect(wrong.errors).toEqual(['URL phải bắt đầu bằng postgresql:// hoặc postgres://']);
    expect(wrong.errors.join()).not.toContain('secret-value');
    expect(read('postgresql://').errors).toHaveLength(1);
  });
});

describe('các nhóm biến chuỗi kết nối', () => {
  it('mongoEnv nhận mongodb:// và mongodb+srv://', () => {
    const errors: string[] = [];
    mongoEnv({ MONGO_URL: MONGO }, errors);
    mongoEnv({ MONGO_URL: 'mongodb+srv://u:p@cluster/db' }, errors);
    expect(errors).toEqual([]);
  });

  it('redisEnv từ chối chuỗi không phải redis', () => {
    const errors: string[] = [];
    redisEnv({ REDIS_URL: 'http://127.0.0.1:16379' }, errors);
    expect(errors).toEqual(['REDIS_URL phải bắt đầu bằng redis:// hoặc rediss://']);
  });
});
