import type { JWTPayload } from 'jose';
import {
  ACCOUNT_TYPES,
  ROLE_CODE_MAX_LENGTH,
  type AccountType,
  type IAccessTokenPayload,
  type IPermissionClaim,
} from './auth.model';

// Claim bắt buộc có trong access token; truyền bản sao vào requiredClaims của jwtVerify.
export const ACCESS_TOKEN_REQUIRED_CLAIMS: readonly string[] = [
  'exp',
  'iat',
  'sub',
  'sid',
  'type',
];

// Kiểm từng claim riêng của access token rồi trả IAccessTokenPayload; claim sai dạng thì ném lỗi.
// Gọi sau jwtVerify (chữ ký, iss, aud, exp đã đúng): identity và JwksVerifier dùng chung để hai bên kiểm giống nhau.
export function parseAccessTokenPayload(
  payload: JWTPayload,
): IAccessTokenPayload {
  const { sub, sid, type, roles, perms, iss, aud, iat, exp } = payload;
  if (!isAccountType(type)) throw new Error('type không hợp lệ');
  if (typeof sub !== 'string') throw new Error('sub không hợp lệ');
  if (typeof sid !== 'string') throw new Error('sid không hợp lệ');
  // roles phải là mảng: chuỗi "XSUPER_ADMIN" mà để lọt thì .includes() thành tìm chuỗi con.
  if (roles !== undefined && !isRoleList(roles)) {
    throw new Error('roles không hợp lệ');
  }
  if (perms !== undefined && !isPermissionList(perms)) {
    throw new Error('perms không hợp lệ');
  }
  if (typeof iss !== 'string' || aud === undefined) {
    throw new Error('iss/aud không hợp lệ');
  }
  if (typeof iat !== 'number' || typeof exp !== 'number') {
    throw new Error('iat/exp không hợp lệ');
  }
  return { sub, type, sid, roles, perms, iss, aud, iat, exp };
}

// Cho biết giá trị có phải một loại tài khoản ('user' | 'admin') không.
function isAccountType(value: unknown): value is AccountType {
  return ACCOUNT_TYPES.some((accountType) => accountType === value);
}

// Cho biết giá trị có phải mảng mã role (chuỗi 1–ROLE_CODE_MAX_LENGTH ký tự) không; role tùy biến cũng hợp lệ.
function isRoleList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every(
      (role) =>
        typeof role === 'string' &&
        role.length > 0 &&
        role.length <= ROLE_CODE_MAX_LENGTH,
    )
  );
}

// Cho biết giá trị có đúng dạng danh sách quyền ({ method, path } đều là chuỗi) không.
function isPermissionList(value: unknown): value is IPermissionClaim[] {
  return Array.isArray(value) && value.every(isPermissionClaim);
}

// Cho biết một phần tử có đúng dạng { method: string, path: string } không.
function isPermissionClaim(value: unknown): value is IPermissionClaim {
  return (
    typeof value === 'object' &&
    value !== null &&
    'method' in value &&
    typeof value.method === 'string' &&
    'path' in value &&
    typeof value.path === 'string'
  );
}
