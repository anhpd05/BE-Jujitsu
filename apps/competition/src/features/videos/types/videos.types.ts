import type { VideoRecord } from '../schemas/video.schema';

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
  matchId?: number | null;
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
  matchId?: number | null;
}

// Bộ lọc danh sách video công khai; trường không có là không lọc.
export interface IPublicVideoFilter {
  eventId?: number;
  athleteId?: number;
  category?: string;
  isFeatured?: boolean;
  page: number;
  limit: number;
}

// Video kèm nhãn trận được gắn ("#12 · Fighting Nam 62kg"); null khi không gắn hoặc trận đã bị xóa.
export interface IVideoWithMatchLabel {
  video: VideoRecord;
  matchLabel: string | null;
}

// Thông tin video lấy từ YouTube oEmbed (oEmbed không trả thời lượng và lượt xem).
export interface IYoutubeMetadata {
  title: string;
  channel: string;
  thumbnailUrl: string | null;
}
