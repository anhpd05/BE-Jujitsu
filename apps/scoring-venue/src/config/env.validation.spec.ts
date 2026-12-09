import { validateEnv } from './env.validation';

const VALID = {
  REDIS_URL: 'redis://localhost:6390',
  WRITER_URL: 'https://api.anhpddev.com/api/scoring/venue',
  VENUE_API_KEY: 'k'.repeat(32),
  VENUE_DESK_CODE: '123456',
  EVENT_ID: '10',
  DAY: '2',
  DAY_PACKAGE_FILE: 'apps/scoring-venue/data/day-package-10-2.json',
};

describe('validateEnv', () => {
  it('đủ biến thì qua; PORT mặc định 3006, EVENT_ID và DAY thành số, OUTBOX_SEND mặc định off', () => {
    const env = validateEnv(VALID);
    expect(env.PORT).toBe(3006);
    expect(env.EVENT_ID).toBe(10);
    expect(env.DAY).toBe(2);
    expect(env.OUTBOX_SEND).toBe('off');
    expect(env.CORS_ORIGIN).toBe('http://localhost:3010');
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
});
