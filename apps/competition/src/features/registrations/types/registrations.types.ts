import type { AthleteGender } from '../../athletes/entities/athlete.entity';
import type {
  Registration,
  RegistrationStatus,
} from '../entities/registration.entity';

// Bản chụp hồ sơ VĐV cho riêng một giải (cột `registrations.snapshot`, tên trường snake_case như response). Chụp đủ
// 7 trường từ hồ sơ gốc lúc hồ sơ được duyệt lần đầu; trước đó cột là null và màn đọc hồ sơ gốc.
export interface IAthleteSnapshot {
  full_name: string;
  gender: AthleteGender;
  dob: string | null;
  cccd: string;
  cccd_front_url: string | null;
  cccd_back_url: string | null;
  avatar_url: string | null;
}

// Một hồ sơ khác (chưa xóa) của cùng VĐV trong cùng giải, để BTC thấy VĐV đi mấy nội dung.
export interface IOtherEntry {
  categoryName: string;
  status: RegistrationStatus;
}

// Hồ sơ (đã nạp giải, VĐV + CLB, hạng mục + loại hình, thành viên) kèm các hồ sơ khác của VĐV trong giải.
export interface IRegistrationView {
  registration: Registration;
  otherEntries: IOtherEntry[];
}
