// Kiểu dữ liệu của access token, dùng chung cho identity (ký) và các service khác (kiểm).

export const ACCOUNT_TYPES = ['user', 'admin'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ROLE_CODES = ['SUPER_ADMIN', 'ADMIN', 'STAFF'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];
export const SUPER_ADMIN: RoleCode = 'SUPER_ADMIN';

export const JWT_ALG = 'RS256';
export const JWT_ISSUER = 'identity';
export const JWT_AUDIENCE = 'vijj-api';

// Header Authorization hợp lệ: "Bearer <token>"; nhóm 1 là token. Guard của service và gateway dùng chung.
export const BEARER_TOKEN_PATTERN = /^Bearer (\S+)$/;

// Global prefix của mọi service (app.setGlobalPrefix). Quyền trong DB lưu path KHÔNG có tiền tố này.
export const API_PREFIX = 'api';

// Một quyền = method + mẫu route không có "/api", ví dụ { method: 'GET', path: '/admin/users/:id' }.
export interface IPermissionClaim {
  method: string;
  path: string;
}

// Method được phép gắn quyền; AdminRouteScanner chặn method khác lúc khởi động, cột permissions.method gõ theo kiểu này.
export const PERMISSION_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
] as const;
export type PermissionMethod = (typeof PERMISSION_METHODS)[number];

// Độ dài tối đa (số ký tự) các cột của bảng permissions: entity identity và AdminRouteScanner dùng chung.
export const PERMISSION_MODULE_MAX_LENGTH = 32;
export const PERMISSION_NAME_MAX_LENGTH = 255;
export const PERMISSION_PATH_MAX_LENGTH = 255;

// Không chứa tên, email, SĐT: ai cầm token cũng đọc được payload.
export interface IAccessTokenPayload {
  sub: string;
  type: AccountType;
  sid: string;
  roles?: RoleCode[];
  perms?: IPermissionClaim[];
  iss: string;
  aud: string | string[];
  iat: number;
  exp: number;
}

// Thứ guard gắn vào req.user sau khi token hợp lệ.
export interface IAuthUser {
  id: string;
  type: AccountType;
  sid: string;
  roles: RoleCode[];
  perms: IPermissionClaim[];
}
