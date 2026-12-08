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
  CLUBS_LIST: {
    appService: 'competition',
    module: 'clubs',
    method: 'GET',
    path: '/competition/admin/clubs',
    name: 'Xem danh sách CLB',
  },
  CLUBS_CREATE: {
    appService: 'competition',
    module: 'clubs',
    method: 'POST',
    path: '/competition/admin/clubs',
    name: 'Thêm CLB',
    requires: ['CLUBS_LIST'],
  },
  CLUBS_UPDATE: {
    appService: 'competition',
    module: 'clubs',
    method: 'PATCH',
    path: '/competition/admin/clubs/:id',
    name: 'Sửa CLB',
    requires: ['CLUBS_LIST'],
  },
  CLUBS_DELETE: {
    appService: 'competition',
    module: 'clubs',
    method: 'DELETE',
    path: '/competition/admin/clubs/:id',
    name: 'Xóa CLB',
    requires: ['CLUBS_LIST'],
  },
  ATHLETES_LIST: {
    appService: 'competition',
    module: 'athletes',
    method: 'GET',
    path: '/competition/admin/athletes',
    name: 'Xem danh sách VĐV',
  },
  ATHLETES_DETAIL: {
    appService: 'competition',
    module: 'athletes',
    method: 'GET',
    path: '/competition/admin/athletes/:id',
    name: 'Xem chi tiết VĐV',
    requires: ['ATHLETES_LIST'],
  },
  ATHLETES_CREATE: {
    appService: 'competition',
    module: 'athletes',
    method: 'POST',
    path: '/competition/admin/athletes',
    name: 'Thêm VĐV',
    requires: ['ATHLETES_LIST', 'CLUBS_LIST'],
  },
  ATHLETES_UPDATE: {
    appService: 'competition',
    module: 'athletes',
    method: 'PATCH',
    path: '/competition/admin/athletes/:id',
    name: 'Sửa VĐV',
    requires: ['ATHLETES_LIST', 'ATHLETES_DETAIL'],
  },
  ATHLETES_DELETE: {
    appService: 'competition',
    module: 'athletes',
    method: 'DELETE',
    path: '/competition/admin/athletes/:id',
    name: 'Xóa VĐV',
    requires: ['ATHLETES_LIST'],
  },
  DISCIPLINES_LIST: {
    appService: 'competition',
    module: 'disciplines',
    method: 'GET',
    path: '/competition/admin/disciplines',
    name: 'Xem danh sách loại hình thi đấu',
  },
  DISCIPLINES_CREATE: {
    appService: 'competition',
    module: 'disciplines',
    method: 'POST',
    path: '/competition/admin/disciplines',
    name: 'Thêm loại hình thi đấu',
    requires: ['DISCIPLINES_LIST'],
  },
  DISCIPLINES_UPDATE: {
    appService: 'competition',
    module: 'disciplines',
    method: 'PATCH',
    path: '/competition/admin/disciplines/:id',
    name: 'Sửa loại hình thi đấu',
    requires: ['DISCIPLINES_LIST'],
  },
  DISCIPLINES_DELETE: {
    appService: 'competition',
    module: 'disciplines',
    method: 'DELETE',
    path: '/competition/admin/disciplines/:id',
    name: 'Xóa loại hình thi đấu',
    requires: ['DISCIPLINES_LIST'],
  },
  EVENTS_LIST: {
    appService: 'competition',
    module: 'events',
    method: 'GET',
    path: '/competition/admin/events',
    name: 'Xem danh sách giải đấu',
  },
  EVENTS_DETAIL: {
    appService: 'competition',
    module: 'events',
    method: 'GET',
    path: '/competition/admin/events/:id',
    name: 'Xem chi tiết giải đấu',
    requires: ['EVENTS_LIST'],
  },
  EVENTS_CREATE: {
    appService: 'competition',
    module: 'events',
    method: 'POST',
    path: '/competition/admin/events',
    name: 'Tạo giải đấu',
    requires: ['EVENTS_LIST'],
  },
  EVENTS_UPDATE: {
    appService: 'competition',
    module: 'events',
    method: 'PATCH',
    path: '/competition/admin/events/:id',
    name: 'Sửa giải đấu (gồm ẩn/hiện, kết thúc giải)',
    requires: ['EVENTS_LIST', 'EVENTS_DETAIL'],
  },
  EVENTS_DELETE: {
    appService: 'competition',
    module: 'events',
    method: 'DELETE',
    path: '/competition/admin/events/:id',
    name: 'Xóa giải đấu',
    requires: ['EVENTS_LIST'],
  },
  CATEGORIES_LIST: {
    appService: 'competition',
    module: 'categories',
    method: 'GET',
    path: '/competition/admin/events/:eventId/categories',
    name: 'Xem danh sách hạng mục của giải',
    requires: ['EVENTS_LIST'],
  },
  CATEGORIES_CREATE: {
    appService: 'competition',
    module: 'categories',
    method: 'POST',
    path: '/competition/admin/events/:eventId/categories/bulk',
    name: 'Tạo hạng mục hàng loạt',
    requires: ['CATEGORIES_LIST', 'EVENTS_LIST', 'DISCIPLINES_LIST'],
  },
  CATEGORIES_DETAIL: {
    appService: 'competition',
    module: 'categories',
    method: 'GET',
    path: '/competition/admin/categories/:id',
    name: 'Xem chi tiết hạng mục',
    requires: ['CATEGORIES_LIST', 'EVENTS_LIST'],
  },
  CATEGORIES_UPDATE: {
    appService: 'competition',
    module: 'categories',
    method: 'PATCH',
    path: '/competition/admin/categories/:id',
    name: 'Sửa hạng mục',
    requires: [
      'CATEGORIES_LIST',
      'EVENTS_LIST',
      'CATEGORIES_DETAIL',
      'DISCIPLINES_LIST',
    ],
  },
  CATEGORIES_DELETE: {
    appService: 'competition',
    module: 'categories',
    method: 'DELETE',
    path: '/competition/admin/categories/:id',
    name: 'Xóa hạng mục',
    requires: ['CATEGORIES_LIST', 'EVENTS_LIST'],
  },
  CATEGORIES_LOCK: {
    appService: 'competition',
    module: 'categories',
    method: 'POST',
    path: '/competition/admin/categories/:id/lock',
    name: 'Khóa danh sách hạng mục',
    requires: ['CATEGORIES_LIST', 'EVENTS_LIST'],
  },
  CATEGORIES_UNLOCK: {
    appService: 'competition',
    module: 'categories',
    method: 'POST',
    path: '/competition/admin/categories/:id/unlock',
    name: 'Mở khóa danh sách hạng mục',
    requires: ['CATEGORIES_LIST', 'EVENTS_LIST'],
  },
  // Hồ sơ đăng ký: response có CCCD nên mọi quyền cần thêm ATHLETES_LIST + ATHLETES_DETAIL.
  REGISTRATIONS_LIST: {
    appService: 'competition',
    module: 'registrations',
    method: 'GET',
    path: '/competition/admin/events/:eventId/registrations',
    name: 'Xem hồ sơ đăng ký của giải',
    requires: ['EVENTS_LIST', 'ATHLETES_LIST', 'ATHLETES_DETAIL'],
  },
  REGISTRATIONS_CLUB_LIST: {
    appService: 'competition',
    module: 'registrations',
    method: 'GET',
    path: '/competition/admin/events/:eventId/clubs/:clubId/registrations',
    name: 'Xem hồ sơ đăng ký của CLB',
    requires: ['EVENTS_LIST', 'CLUBS_LIST', 'ATHLETES_LIST', 'ATHLETES_DETAIL'],
  },
  REGISTRATIONS_CLUB_ATHLETES: {
    appService: 'competition',
    module: 'registrations',
    method: 'GET',
    path: '/competition/admin/events/:eventId/clubs/:clubId/athlete-entries',
    name: 'Xem VĐV của CLB đã đăng ký nội dung nào',
    requires: ['EVENTS_LIST', 'CLUBS_LIST'],
  },
  REGISTRATIONS_CREATE: {
    appService: 'competition',
    module: 'registrations',
    method: 'POST',
    path: '/competition/admin/events/:eventId/registrations/individual',
    name: 'Đăng ký VĐV vào nội dung cá nhân',
    requires: [
      'REGISTRATIONS_CLUB_LIST',
      'REGISTRATIONS_CLUB_ATHLETES',
      'EVENTS_LIST',
      'CLUBS_LIST',
      'ATHLETES_LIST',
      'ATHLETES_DETAIL',
      'CATEGORIES_LIST',
    ],
  },
  REGISTRATIONS_CREATE_TEAM: {
    appService: 'competition',
    module: 'registrations',
    method: 'POST',
    path: '/competition/admin/events/:eventId/registrations/team',
    name: 'Đăng ký đội vào nội dung đồng đội',
    requires: [
      'REGISTRATIONS_CLUB_LIST',
      'REGISTRATIONS_CLUB_ATHLETES',
      'EVENTS_LIST',
      'CLUBS_LIST',
      'ATHLETES_LIST',
      'ATHLETES_DETAIL',
      'CATEGORIES_LIST',
    ],
  },
  REGISTRATIONS_CANCEL: {
    appService: 'competition',
    module: 'registrations',
    method: 'DELETE',
    path: '/competition/admin/registrations/:id/cancel',
    name: 'Hủy hồ sơ đăng ký chờ duyệt',
    requires: [
      'REGISTRATIONS_CLUB_LIST',
      'EVENTS_LIST',
      'CLUBS_LIST',
      'ATHLETES_LIST',
      'ATHLETES_DETAIL',
    ],
  },
  REGISTRATIONS_APPROVE: {
    appService: 'competition',
    module: 'registrations',
    method: 'POST',
    path: '/competition/admin/registrations/:id/approve',
    name: 'Duyệt hồ sơ đăng ký',
    requires: [
      'REGISTRATIONS_LIST',
      'EVENTS_LIST',
      'ATHLETES_LIST',
      'ATHLETES_DETAIL',
    ],
  },
  REGISTRATIONS_APPROVE_ALL: {
    appService: 'competition',
    module: 'registrations',
    method: 'POST',
    path: '/competition/admin/events/:eventId/registrations/approve-all',
    name: 'Duyệt hết hồ sơ chờ duyệt của giải',
    requires: [
      'REGISTRATIONS_LIST',
      'EVENTS_LIST',
      'ATHLETES_LIST',
      'ATHLETES_DETAIL',
    ],
  },
  REGISTRATIONS_REJECT: {
    appService: 'competition',
    module: 'registrations',
    method: 'POST',
    path: '/competition/admin/registrations/:id/reject',
    name: 'Từ chối hồ sơ đăng ký',
    requires: [
      'REGISTRATIONS_LIST',
      'EVENTS_LIST',
      'ATHLETES_LIST',
      'ATHLETES_DETAIL',
    ],
  },
  REGISTRATIONS_DISQUALIFY: {
    appService: 'competition',
    module: 'registrations',
    method: 'POST',
    path: '/competition/admin/registrations/:id/disqualify',
    name: 'Loại hồ sơ đăng ký',
    requires: [
      'REGISTRATIONS_LIST',
      'EVENTS_LIST',
      'ATHLETES_LIST',
      'ATHLETES_DETAIL',
    ],
  },
  REGISTRATIONS_DELETE: {
    appService: 'competition',
    module: 'registrations',
    method: 'DELETE',
    path: '/competition/admin/registrations/:id',
    name: 'Gỡ hồ sơ đăng ký',
    requires: [
      'REGISTRATIONS_LIST',
      'EVENTS_LIST',
      'ATHLETES_LIST',
      'ATHLETES_DETAIL',
    ],
  },
  REGISTRATIONS_UPDATE_SNAPSHOT: {
    appService: 'competition',
    module: 'registrations',
    method: 'PATCH',
    path: '/competition/admin/registrations/:id/snapshot',
    name: 'Sửa bản chụp hồ sơ VĐV của giải',
    requires: [
      'REGISTRATIONS_LIST',
      'EVENTS_LIST',
      'ATHLETES_LIST',
      'ATHLETES_DETAIL',
      'ATHLETES_UPDATE',
    ],
  },
  BRACKETS_DETAIL: {
    appService: 'competition',
    module: 'brackets',
    method: 'GET',
    path: '/competition/admin/categories/:id/bracket',
    name: 'Xem sơ đồ thi đấu của hạng mục',
    requires: ['CATEGORIES_LIST', 'EVENTS_LIST'],
  },
  BRACKETS_SETUP: {
    appService: 'competition',
    module: 'brackets',
    method: 'GET',
    path: '/competition/admin/categories/:id/bracket/setup',
    name: 'Xem VĐV đủ điều kiện bốc thăm của hạng mục',
    requires: ['CATEGORIES_LIST', 'EVENTS_LIST'],
  },
  BRACKETS_CREATE: {
    appService: 'competition',
    module: 'brackets',
    method: 'POST',
    path: '/competition/admin/categories/:id/bracket',
    name: 'Bốc thăm sơ đồ thi đấu',
    requires: [
      'BRACKETS_DETAIL',
      'BRACKETS_SETUP',
      'CATEGORIES_LIST',
      'EVENTS_LIST',
    ],
  },
  BRACKETS_REDRAW: {
    appService: 'competition',
    module: 'brackets',
    method: 'POST',
    path: '/competition/admin/categories/:id/bracket/redraw',
    name: 'Bốc thăm lại sơ đồ thi đấu',
    requires: [
      'BRACKETS_DETAIL',
      'BRACKETS_PUBLISH',
      'CATEGORIES_LIST',
      'EVENTS_LIST',
    ],
  },
  BRACKETS_PUBLISH: {
    appService: 'competition',
    module: 'brackets',
    method: 'POST',
    path: '/competition/admin/categories/:id/bracket/publish',
    name: 'Công bố sơ đồ thi đấu',
    requires: ['BRACKETS_DETAIL', 'CATEGORIES_LIST', 'EVENTS_LIST'],
  },
  BRACKETS_UPDATE_SLOTS: {
    appService: 'competition',
    module: 'brackets',
    method: 'PUT',
    path: '/competition/admin/categories/:id/bracket/slots',
    name: 'Xếp tay vị trí sơ đồ loại trực tiếp',
    requires: [
      'BRACKETS_DETAIL',
      'BRACKETS_SETUP',
      'CATEGORIES_LIST',
      'EVENTS_LIST',
    ],
  },
  BRACKETS_SWAP_CORNERS: {
    appService: 'competition',
    module: 'brackets',
    method: 'PUT',
    path: '/competition/admin/categories/:id/bracket/corners',
    name: 'Đổi góc đỏ, xanh của trận vòng tròn',
    requires: ['BRACKETS_DETAIL', 'CATEGORIES_LIST', 'EVENTS_LIST'],
  },
  MATCHES_LIST: {
    appService: 'competition',
    module: 'matches',
    method: 'GET',
    path: '/competition/admin/events/:eventId/matches',
    name: 'Xem danh sách trận của giải',
    requires: ['EVENTS_LIST'],
  },
  MATCHES_DETAIL: {
    appService: 'competition',
    module: 'matches',
    method: 'GET',
    path: '/competition/admin/matches/:id',
    name: 'Xem chi tiết trận',
    requires: ['MATCHES_LIST', 'EVENTS_LIST'],
  },
  MATCHES_RECORD_RESULT: {
    appService: 'competition',
    module: 'matches',
    method: 'PUT',
    path: '/competition/admin/matches/:id/result',
    name: 'Ghi kết quả trận',
    requires: ['MATCHES_LIST', 'MATCHES_DETAIL', 'EVENTS_LIST'],
  },
  SCHEDULES_DETAIL: {
    appService: 'competition',
    module: 'schedules',
    method: 'GET',
    path: '/competition/admin/events/:eventId/schedule',
    name: 'Xem bảng xếp sàn',
    requires: ['EVENTS_LIST', 'MATCHES_LIST'],
  },
  SCHEDULES_UPDATE: {
    appService: 'competition',
    module: 'schedules',
    method: 'PUT',
    path: '/competition/admin/events/:eventId/schedule',
    name: 'Lưu bảng xếp sàn nháp',
    requires: ['SCHEDULES_DETAIL', 'EVENTS_LIST', 'MATCHES_LIST'],
  },
  SCHEDULES_PUBLISH: {
    appService: 'competition',
    module: 'schedules',
    method: 'POST',
    path: '/competition/admin/events/:eventId/schedule/publish',
    name: 'Công bố lịch thi đấu',
    requires: [
      'SCHEDULES_DETAIL',
      'SCHEDULES_UPDATE',
      'EVENTS_LIST',
      'MATCHES_LIST',
    ],
  },
  SCHEDULES_DAYS: {
    appService: 'competition',
    module: 'schedules',
    method: 'GET',
    path: '/competition/admin/events/:eventId/days',
    name: 'Xem ngày thi đấu của giải',
    requires: ['EVENTS_LIST'],
  },
  PRODUCTS_LIST: {
    appService: 'commerce',
    module: 'products',
    method: 'GET',
    path: '/commerce/admin/products',
    name: 'Xem danh sách sản phẩm',
  },
  PRODUCTS_DETAIL: {
    appService: 'commerce',
    module: 'products',
    method: 'GET',
    path: '/commerce/admin/products/:id',
    name: 'Xem chi tiết sản phẩm',
    requires: ['PRODUCTS_LIST'],
  },
  PRODUCTS_CREATE: {
    appService: 'commerce',
    module: 'products',
    method: 'POST',
    path: '/commerce/admin/products',
    name: 'Tạo sản phẩm (kèm biến thể)',
    requires: ['PRODUCTS_LIST'],
  },
  PRODUCTS_UPDATE: {
    appService: 'commerce',
    module: 'products',
    method: 'PATCH',
    path: '/commerce/admin/products/:id',
    name: 'Sửa sản phẩm (gồm ngừng bán)',
    requires: ['PRODUCTS_LIST', 'PRODUCTS_DETAIL'],
  },
  PRODUCTS_DELETE: {
    appService: 'commerce',
    module: 'products',
    method: 'DELETE',
    path: '/commerce/admin/products/:id',
    name: 'Xóa sản phẩm chưa bán',
    requires: ['PRODUCTS_LIST'],
  },
  PRODUCT_VARIANTS_CREATE: {
    appService: 'commerce',
    module: 'products',
    method: 'POST',
    path: '/commerce/admin/products/:id/variants',
    name: 'Thêm biến thể sản phẩm',
    requires: ['PRODUCTS_LIST', 'PRODUCTS_DETAIL'],
  },
  PRODUCT_VARIANTS_UPDATE: {
    appService: 'commerce',
    module: 'products',
    method: 'PATCH',
    path: '/commerce/admin/variants/:id',
    name: 'Sửa biến thể (giá, tồn kho, ngừng bán)',
    requires: ['PRODUCTS_LIST', 'PRODUCTS_DETAIL'],
  },
  PRODUCT_VARIANTS_DELETE: {
    appService: 'commerce',
    module: 'products',
    method: 'DELETE',
    path: '/commerce/admin/variants/:id',
    name: 'Xóa biến thể chưa bán',
    requires: ['PRODUCTS_LIST', 'PRODUCTS_DETAIL'],
  },
  ORDERS_LIST: {
    appService: 'commerce',
    module: 'orders',
    method: 'GET',
    path: '/commerce/admin/orders',
    name: 'Xem danh sách đơn hàng',
  },
  ORDERS_DETAIL: {
    appService: 'commerce',
    module: 'orders',
    method: 'GET',
    path: '/commerce/admin/orders/:code',
    name: 'Xem chi tiết đơn hàng',
    requires: ['ORDERS_LIST'],
  },
  ORDERS_APPROVE: {
    appService: 'commerce',
    module: 'orders',
    method: 'POST',
    path: '/commerce/admin/orders/:code/approve',
    name: 'Duyệt đơn đã thanh toán',
    requires: ['ORDERS_LIST', 'ORDERS_DETAIL'],
  },
  ORDERS_SHIP: {
    appService: 'commerce',
    module: 'orders',
    method: 'POST',
    path: '/commerce/admin/orders/:code/ship',
    name: 'Chuyển đơn sang đang giao',
    requires: ['ORDERS_LIST', 'ORDERS_DETAIL'],
  },
  ORDERS_DELIVER: {
    appService: 'commerce',
    module: 'orders',
    method: 'POST',
    path: '/commerce/admin/orders/:code/deliver',
    name: 'Xác nhận đã giao',
    requires: ['ORDERS_LIST', 'ORDERS_DETAIL'],
  },
  ORDERS_COMPLETE: {
    appService: 'commerce',
    module: 'orders',
    method: 'POST',
    path: '/commerce/admin/orders/:code/complete',
    name: 'Hoàn tất đơn đã giao',
    requires: ['ORDERS_LIST', 'ORDERS_DETAIL'],
  },
  ORDERS_CANCEL: {
    appService: 'commerce',
    module: 'orders',
    method: 'POST',
    path: '/commerce/admin/orders/:code/cancel',
    name: 'Hủy đơn (đơn đã trả tiền chuyển sang chờ hoàn tiền)',
    requires: ['ORDERS_LIST', 'ORDERS_DETAIL'],
  },
  ORDERS_REFUND: {
    appService: 'commerce',
    module: 'orders',
    method: 'POST',
    path: '/commerce/admin/orders/:code/refund',
    name: 'Xác nhận đã hoàn tiền',
    requires: ['ORDERS_LIST', 'ORDERS_DETAIL'],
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
