import type { AnnouncementType } from '../schemas/announcement.schema';

// Dữ liệu tạo thông báo đã đổi sang tên trường của entity.
export interface IAnnouncementCreateInput {
  type?: AnnouncementType;
  title: string;
  body?: string;
  imageUrl?: string | null;
  athleteId?: number | null;
  matchId?: number | null;
  isVisible?: boolean;
  // Vị trí tính từ 1; không có thì xếp cuối.
  position?: number;
  sendPush?: boolean;
}

// Trường được sửa trên thông báo; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined.
export interface IAnnouncementChanges {
  type?: AnnouncementType;
  title?: string;
  body?: string;
  imageUrl?: string | null;
  athleteId?: number | null;
  matchId?: number | null;
  isVisible?: boolean;
  position?: number;
}
