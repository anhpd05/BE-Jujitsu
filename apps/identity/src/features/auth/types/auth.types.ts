// Controller bắt lỗi này để trả 429 + header Retry-After.
export class LoginLockedError extends Error {
  constructor(readonly retryAfterMs: number) {
    super('LOGIN_LOCKED');
  }
}

export interface IIssuedTokens {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: number;
}
