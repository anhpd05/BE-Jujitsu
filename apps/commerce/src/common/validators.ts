// Dùng với @Transform: bỏ khoảng trắng hai đầu chuỗi; giá trị không phải chuỗi giữ nguyên để validator báo lỗi.
export const trimStringField = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Query string luôn là chuỗi: "true"/"false" đổi sang boolean, chuỗi khác giữ nguyên để IsBoolean báo lỗi.
export const parseBooleanQuery = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;
