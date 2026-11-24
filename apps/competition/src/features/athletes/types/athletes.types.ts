import type { AthleteGender } from '../entities/athlete.entity';

// Trường được sửa trên VĐV; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined (null là xóa giá trị).
export interface IAthleteChanges {
  fullName?: string;
  gender?: AthleteGender;
  dob?: string | null;
  cccd?: string;
  cccdFront?: string | null;
  cccdBack?: string | null;
  avatar?: string | null;
  isActive?: boolean;
}

// Bộ lọc danh sách VĐV; page và limit đã có giá trị mặc định.
export interface IAthleteListFilter {
  page: number;
  limit: number;
  clubId?: number;
  search?: string;
  isActive?: boolean;
}
