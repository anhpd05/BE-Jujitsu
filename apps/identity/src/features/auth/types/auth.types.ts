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

// Hồ sơ /me (chỉ để hiển thị). Kiểu field là kiểu khi trả cho FE; cách lưu trong Redis xem profile-cache.ts.
export interface IUserProfile {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  status: string;
}

export interface IPermissionView {
  id: number;
  code: string;
  app_service: string;
  module: string;
  method: string;
  path: string;
  name: string;
}

export interface IAdminProfile {
  id: string;
  email: string;
  full_name: string;
  status: string;
  role: string;
  permissions: IPermissionView[];
}
