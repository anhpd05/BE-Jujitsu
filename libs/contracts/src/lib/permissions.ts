// Danh mục quyền admin của mọi service: một nguồn cho guard (route khai @AdminRoute('<code>')), identity (ghi bảng
// permissions lúc khởi động) và FE (chép danh sách code). Khóa của mỗi mục là code.
// Không đổi tên code, không đổi method/path của code đã dùng nếu không có migration đi kèm: identity upsert theo
// method + path, nên đổi tên code ở cùng path thì dòng cũ bị đổi tên (FE đang chép tên cũ sẽ lệch), còn đổi path
// của code đã có thì trùng code và identity không khởi động được.

// Method được phép gắn quyền; cột permissions.method gõ theo kiểu này.
export const PERMISSION_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
] as const;
export type PermissionMethod = (typeof PERMISSION_METHODS)[number];

// Độ dài tối đa (số ký tự) các cột của bảng permissions; entity identity và spec danh mục dùng chung.
export const PERMISSION_CODE_MAX_LENGTH = 64;
export const PERMISSION_APP_SERVICE_MAX_LENGTH = 32;
export const PERMISSION_MODULE_MAX_LENGTH = 32;
export const PERMISSION_NAME_MAX_LENGTH = 255;
export const PERMISSION_PATH_MAX_LENGTH = 255;

// Một quyền = một route admin. path là mẫu route không có "/api" (guard so với toPermissionPath(req.route.path)):
// identity là '/admin/...', service có prefix riêng là '/<appService>/admin/...'. requires: quyền phải bật kèm.
export interface IPermissionDef {
  appService: string;
  module: string;
  method: PermissionMethod;
  path: string;
  name: string;
  requires?: readonly string[];
}

// Mọi quyền admin. Thêm route admin mới: thêm một mục ở đây rồi gắn @AdminRoute('<code>') lên route.
export const ALL_PERMISSIONS = {
  USERS_LIST: {
    appService: 'identity',
    module: 'users',
    method: 'GET',
    path: '/admin/users',
    name: 'Xem danh sách fan',
  },
  USERS_DETAIL: {
    appService: 'identity',
    module: 'users',
    method: 'GET',
    path: '/admin/users/:id',
    name: 'Xem chi tiết fan',
    requires: ['USERS_LIST'],
  },
  USERS_CREATE: {
    appService: 'identity',
    module: 'users',
    method: 'POST',
    path: '/admin/users',
    name: 'Tạo tài khoản fan',
    requires: ['USERS_LIST'],
  },
  USERS_UPDATE: {
    appService: 'identity',
    module: 'users',
    method: 'PATCH',
    path: '/admin/users/:id',
    name: 'Sửa tài khoản fan',
    requires: ['USERS_LIST', 'USERS_DETAIL'],
  },
  USERS_DELETE: {
    appService: 'identity',
    module: 'users',
    method: 'DELETE',
    path: '/admin/users/:id',
    name: 'Xóa tài khoản fan',
    requires: ['USERS_LIST'],
  },
  USERS_RESTORE: {
    appService: 'identity',
    module: 'users',
    method: 'POST',
    path: '/admin/users/:id/restore',
    name: 'Khôi phục tài khoản fan',
    requires: ['USERS_LIST'],
  },
  PERMISSIONS_LIST: {
    appService: 'identity',
    module: 'permissions',
    method: 'GET',
    path: '/admin/permissions',
    name: 'Xem danh mục quyền',
  },
  ROLES_LIST: {
    appService: 'identity',
    module: 'roles',
    method: 'GET',
    path: '/admin/roles',
    name: 'Xem vai trò',
    requires: ['PERMISSIONS_LIST'],
  },
  ADMINS_LIST: {
    appService: 'identity',
    module: 'admins',
    method: 'GET',
    path: '/admin/admins',
    name: 'Xem tài khoản quản trị',
  },
} as const satisfies Record<string, IPermissionDef>;

// Tên một quyền trong danh mục, vd 'USERS_LIST'.
export type PermissionCode = keyof typeof ALL_PERMISSIONS;

// Cho biết chuỗi có phải code của một quyền trong danh mục không.
export function isPermissionCode(value: string): value is PermissionCode {
  return Object.hasOwn(ALL_PERMISSIONS, value);
}

// Một quyền đã chọn mà thiếu quyền phụ thuộc: code của nó và các code nó cần nhưng chưa chọn.
export interface IMissingRequires {
  code: string;
  requires: string[];
}

// Với tập code đã chọn cho một role, trả các quyền thiếu quyền phụ thuộc; rỗng nghĩa là hợp lệ.
// Code không có trong danh mục bị bỏ qua: nơi gọi tự kiểm bằng isPermissionCode trước.
export function findMissingRequires(
  codes: readonly string[],
): IMissingRequires[] {
  const chosen = new Set(codes);
  return [...chosen].flatMap((code) => {
    if (!isPermissionCode(code)) return [];
    const def: IPermissionDef = ALL_PERMISSIONS[code];
    const missing = (def.requires ?? []).filter((need) => !chosen.has(need));
    return missing.length > 0 ? [{ code, requires: missing }] : [];
  });
}
