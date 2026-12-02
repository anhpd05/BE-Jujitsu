import type { AthleteGender } from '../../athletes/entities/athlete.entity';

// Phần hồ sơ VĐV ghi đè cho riêng một giải (cột `registrations.snapshot`, tên trường snake_case như response).
// Hồ sơ hiển thị = hồ sơ VĐV gốc, trường nào có trong snapshot thì lấy snapshot; `full_name` luôn có.
export interface IAthleteSnapshot {
  full_name: string;
  gender?: AthleteGender;
  dob?: string | null;
  cccd?: string;
  cccd_front_url?: string | null;
  cccd_back_url?: string | null;
  avatar_url?: string | null;
}
