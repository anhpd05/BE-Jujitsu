// Danh sách nhóm quyền trên CMS: giá trị `module` của @AdminRoute({ module, name }), lưu ở cột permissions.module.
// Feature có route admin mới thì thêm một khóa ở đây; giá trị = tên thư mục feature (rules/kien-truc-code.md luật 13).
// Đổi giá trị đã có làm đổi nhóm của mọi quyền thuộc nó trong DB (PermissionSyncService ghi lại lúc khởi động).
export const ADMIN_MODULES = {
  USERS: 'users',
} as const;
