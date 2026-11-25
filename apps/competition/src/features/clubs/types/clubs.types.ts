import type { Club } from '../entities/club.entity';

// Trường được sửa trên CLB; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined.
export interface IClubChanges {
  name?: string;
  shortName?: string;
  city?: string;
  contactName?: string;
  contactPhone?: string;
  email?: string;
}

// Một CLB kèm số VĐV đang hoạt động (chưa xóa, is_active = true) của CLB đó.
export interface IClubWithAthleteCount {
  club: Club;
  activeAthleteCount: number;
}
