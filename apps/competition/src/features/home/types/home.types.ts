import type { AnnouncementRecord } from '../../announcements/schemas/announcement.schema';
import type { Event } from '../../events/entities/event.entity';
import type { IMedalTallyRow } from '../../results/types/results.types';
import type { VideoRecord } from '../../videos/schemas/video.schema';

// Tổng kết giải ENDED mới nhất: giải và các CLB đầu bảng tổng sắp.
export interface IHomeRecap {
  event: Event;
  standings: IMedalTallyRow[];
}

// VĐV nổi bật đã thu gọn: chỉ trường công khai, không mang entity Athlete (có CCCD, ngày sinh).
export interface IHomeSpotlight {
  id: number;
  fullName: string;
  clubName: string;
  avatarUrl: string | null;
  goldMedals: number;
  finishedMatches: number;
  firstYear: number;
}

// Dữ liệu gom cho trang chủ app; phần nào không có hoặc lỗi thì null / mảng rỗng.
export interface IHomeFeed {
  upcomingEvent: Event | null;
  recap: IHomeRecap | null;
  spotlight: IHomeSpotlight | null;
  featuredVideos: VideoRecord[];
  news: AnnouncementRecord[];
}

// Kết quả tải phần tổng kết giải: VĐV nổi bật lấy từ cùng kết quả giải nên tải chung.
export interface IHomeRecapWithSpotlight {
  recap: IHomeRecap | null;
  spotlight: IHomeSpotlight | null;
}
