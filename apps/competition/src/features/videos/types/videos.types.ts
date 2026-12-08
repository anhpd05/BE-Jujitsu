// Trường được sửa trên video; chỉ chứa trường có giá trị (null là xóa liên kết).
export interface IVideoChanges {
  url?: string;
  title?: string;
  category?: string;
  displayOrder?: number;
  isFeatured?: boolean;
  isActive?: boolean;
  eventId?: number | null;
  athleteId?: number | null;
  matchId?: string | null;
}

// Dữ liệu thêm video đã đổi sang tên camelCase của service.
export interface IVideoCreateInput {
  url: string;
  title: string;
  category?: string;
  displayOrder?: number;
  isFeatured?: boolean;
  isActive?: boolean;
  eventId?: number | null;
  athleteId?: number | null;
  matchId?: string | null;
}

// Thông tin video lấy từ YouTube oEmbed (oEmbed không trả thời lượng và lượt xem).
export interface IYoutubeMetadata {
  title: string;
  channel: string;
  thumbnailUrl: string | null;
}
