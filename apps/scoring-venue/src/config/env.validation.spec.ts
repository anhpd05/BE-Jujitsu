import { validateEnv } from './env.validation';

const VALID = {
  REDIS_URL: 'redis://localhost:6390',
  WRITER_URL: 'https://api.anhpddev.com/api/scoring/venue',
  VENUE_API_KEY: 'k'.repeat(32),
  VENUE_DESK_CODE: '123456',
  EVENT_ID: '10',
  DAY_PACKAGE_FILE: 'apps/scoring-venue/data/day-package-10-2.json',
};

describe('validateEnv', () => {
  it('đủ biến thì qua; PORT mặc định 3006, EVENT_ID thành số, OUTBOX_SEND mặc định off', () => {
    const env = validateEnv(VALID);
    expect(env.PORT).toBe(3006);
    expect(env.EVENT_ID).toBe(10);
    expect(env.OUTBOX_SEND).toBe('off');
    expect(env.CORS_ORIGIN).toEqual(['http://localhost:3010']);
    expect(env.HOST).toBe('127.0.0.1');
    expect(validateEnv({ ...VALID, PORT: '3106' }).PORT).toBe(3106);
  });

  it('thiếu VENUE_DESK_CODE → lỗi nêu tên biến', () => {
    const withoutDeskCode: Record<string, string> = { ...VALID };
    delete withoutDeskCode.VENUE_DESK_CODE;
    expect(() => validateEnv(withoutDeskCode)).toThrow('VENUE_DESK_CODE');
  });

  it("OUTBOX_SEND chỉ nhận 'on' hoặc 'off'", () => {
    expect(() => validateEnv({ ...VALID, OUTBOX_SEND: 'maybe' })).toThrow(
      'OUTBOX_SEND',
    );
  });

  it('chấm qua LAN: HOST=0.0.0.0 và CORS_ORIGIN là IP LAN thì qua; HOST không phải IPv4 → lỗi', () => {
    const lan = validateEnv({
      ...VALID,
      HOST: '0.0.0.0',
      CORS_ORIGIN: 'http://192.168.50.10:3010',
    });
    expect(lan.HOST).toBe('0.0.0.0');
    expect(lan.CORS_ORIGIN).toEqual(['http://192.168.50.10:3010']);
    expect(() => validateEnv({ ...VALID, HOST: 'laptop-san' })).toThrow('HOST');
  });

  it('venue trên VPS: không có file, không có EVENT_ID thì qua; CORS_ORIGIN nhiều origin', () => {
    const vps: Record<string, string> = {
      ...VALID,
      CORS_ORIGIN: 'https://anhpddev.com, http://localhost:3010',
    };
    delete vps.DAY_PACKAGE_FILE;
    delete vps.EVENT_ID;
    const env = validateEnv(vps);
    expect(env.EVENT_ID).toBeUndefined();
    expect(env.DAY_PACKAGE_FILE).toBeUndefined();
    expect(env.CORS_ORIGIN).toEqual([
      'https://anhpddev.com',
      'http://localhost:3010',
    ]);
    expect(env.COMPETITION_PUBLIC_URL).toBe(
      'https://api.anhpddev.com/api/competition/public',
    );
  });

  it('có DAY_PACKAGE_FILE mà thiếu EVENT_ID → lỗi nêu EVENT_ID', () => {
    const withoutEvent: Record<string, string> = { ...VALID };
    delete withoutEvent.EVENT_ID;
    expect(() => validateEnv(withoutEvent)).toThrow('EVENT_ID');
  });

  it('DAY_PACKAGE_FILE và EVENT_ID rỗng (chép nguyên .env.example) thì qua', () => {
    const env = validateEnv({ ...VALID, DAY_PACKAGE_FILE: '', EVENT_ID: '' });
    expect(env.DAY_PACKAGE_FILE).toBeUndefined();
  });

  it('CORS_ORIGIN có / ở cuối → lỗi', () => {
    expect(() =>
      validateEnv({ ...VALID, CORS_ORIGIN: 'https://anhpddev.com/' }),
    ).toThrow('CORS_ORIGIN');
  });
});
