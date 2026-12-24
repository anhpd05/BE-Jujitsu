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
  avatar_url: string | null;
  status: string;
}

// Trường fan tự sửa được; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined. avatarUrl null là xóa ảnh.
export interface IUserProfileChanges {
  fullName?: string;
  phone?: string;
  avatarUrl?: string | null;
}

// Mọi thứ app cần để POST multipart lên Cloudinary: file + mọi trường trừ upload_url, max_bytes.
export interface IAvatarUploadSignature {
  upload_url: string;
  api_key: string;
  allowed_formats: string;
  folder: string;
  overwrite: string;
  public_id: string;
  timestamp: number;
  signature: string;
  max_bytes: number;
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
