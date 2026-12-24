// Hồ sơ /me lưu trong Redis dạng Hash: mỗi trường một field, mở RedisInsight xem từng field được.
// Hash chỉ chứa chuỗi nên: trường null thì không ghi field (đọc lại thiếu field → null); mảng permissions ghi dạng JSON.
// Đọc ra thiếu field bắt buộc hoặc sai dạng → trả null, nơi gọi coi như chưa có cache và đọc lại DB.

import type {
  IAdminProfile,
  IPermissionView,
  IUserProfile,
} from './types/auth.types';

// Đổi hồ sơ fan thành các field của Hash; phone, avatar_url null thì bỏ field đó.
export function userProfileToHash(
  profile: IUserProfile,
): Record<string, string> {
  const { phone, avatar_url, ...requiredFields } = profile;
  return {
    ...requiredFields,
    ...(phone === null ? {} : { phone }),
    ...(avatar_url === null ? {} : { avatar_url }),
  };
}

// Đổi hồ sơ admin thành các field của Hash; permissions ghi thành chuỗi JSON.
export function adminProfileToHash(
  profile: IAdminProfile,
): Record<string, string> {
  return { ...profile, permissions: JSON.stringify(profile.permissions) };
}

// Đọc hồ sơ fan từ Hash; thiếu field bắt buộc thì trả null.
export function readUserProfileHash(
  hash: Record<string, string>,
): IUserProfile | null {
  const { id, email, full_name, phone, avatar_url, status } = hash;
  if (!id || !email || !full_name || !status) return null;
  return {
    id,
    email,
    full_name,
    phone: phone ?? null,
    avatar_url: avatar_url ?? null,
    status,
  };
}

// Đọc hồ sơ admin từ Hash; thiếu field bắt buộc hoặc permissions không phải danh sách quyền thì trả null.
export function readAdminProfileHash(
  hash: Record<string, string>,
): IAdminProfile | null {
  const { id, email, full_name, status, role } = hash;
  if (!id || !email || !full_name || !status || !role || !hash.permissions) {
    return null;
  }
  const permissions: unknown = JSON.parse(hash.permissions);
  if (!Array.isArray(permissions) || !permissions.every(isPermissionView)) {
    return null;
  }
  return { id, email, full_name, status, role, permissions };
}

// Kiểm một phần tử đọc từ JSON có đủ id (số) và code, app_service, module, method, path, name (chuỗi) không.
function isPermissionView(value: unknown): value is IPermissionView {
  if (typeof value !== 'object' || value === null) return false;
  const item: Record<string, unknown> = { ...value };
  return (
    typeof item.id === 'number' &&
    ['code', 'app_service', 'module', 'method', 'path', 'name'].every(
      (field) => typeof item[field] === 'string',
    )
  );
}
