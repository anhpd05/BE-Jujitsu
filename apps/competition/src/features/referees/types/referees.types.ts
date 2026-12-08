import type { Club } from '../../clubs/entities/club.entity';
import type { Referee } from '../entities/referee.entity';

// Trường được sửa trên hồ sơ trọng tài; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined (null là xóa).
export interface IRefereeChanges {
  fullName?: string;
  level?: string;
  nationality?: string;
  birthYear?: number | null;
  clubId?: number | null;
}

// Hồ sơ trọng tài kèm CLB hiện tại (null khi chưa có đơn vị).
export type IRefereeWithClub = Referee & { club: Club | null };
