// Dữ liệu thêm banner đã đổi sang tên camelCase của service.
export interface IBannerCreateInput {
  title: string;
  imageUrl: string;
  linkUrl?: string | null;
  isActive?: boolean;
  startsAt?: Date | null;
  endsAt?: Date | null;
  // Vị trí tính từ 1; không có thì xếp cuối.
  position?: number;
}

// Trường được sửa trên banner; chỉ chứa trường có gửi (null ở linkUrl, startsAt, endsAt là xóa giá trị).
export interface IBannerChanges {
  title?: string;
  imageUrl?: string;
  linkUrl?: string | null;
  isActive?: boolean;
  startsAt?: Date | null;
  endsAt?: Date | null;
  position?: number;
}
