import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { VenueApiKeyGuard } from './venue-api-key.guard';

const KEY = 'k'.repeat(32);
const guard = new VenueApiKeyGuard({
  getOrThrow: () => KEY,
} as unknown as ConfigService);

// Context giả chỉ đủ cho guard: trả request có headers.
const contextWith = (headers: Record<string, string>) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  }) as unknown as ExecutionContext;

describe('VenueApiKeyGuard', () => {
  it('đúng khóa → cho qua', () => {
    expect(guard.canActivate(contextWith({ 'x-venue-key': KEY }))).toBe(true);
  });

  it('thiếu header → 401', () => {
    expect(() => guard.canActivate(contextWith({}))).toThrow(
      UnauthorizedException,
    );
  });

  it('khóa sai, cùng độ dài → 401', () => {
    expect(() =>
      guard.canActivate(contextWith({ 'x-venue-key': 'x'.repeat(32) })),
    ).toThrow(UnauthorizedException);
  });

  it('khóa khác độ dài → 401', () => {
    expect(() =>
      guard.canActivate(contextWith({ 'x-venue-key': 'k'.repeat(31) })),
    ).toThrow(UnauthorizedException);
  });
});
