import type {
  BracketType,
  Category,
  CategoryGender,
  CategoryType,
} from '../entities/category.entity';

// Số hồ sơ đăng ký (cá nhân, trưởng đội chưa xóa) của một hạng mục: tổng, đã duyệt (CONFIRMED), chờ duyệt (PENDING).
export interface IRegistrationCounts {
  total: number;
  approved: number;
  pending: number;
}

// Một hạng mục của danh sách admin kèm số hồ sơ đăng ký.
export interface ICategoryWithCounts {
  category: Category;
  counts: IRegistrationCounts;
}

// Trường được sửa trên hạng mục; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined (null là xóa giá trị).
export interface ICategoryChanges {
  name?: string;
  code?: string;
  disciplineId?: number;
  weightClass?: string | null;
  gender?: CategoryGender | null;
  ageMin?: number | null;
  ageMax?: number | null;
  type?: CategoryType;
  bracketType?: BracketType;
  maxParticipants?: number | null;
}

// Một dòng bị bỏ khi tạo hàng loạt: dòng nào (hạng cân, tên) và vì sao (mã lỗi).
export interface IBulkCreateFailure {
  weightClass: string | null;
  name: string;
  reason: string;
}

// Kết quả tạo hàng loạt: số hạng mục đã tạo và các dòng bị bỏ.
export interface IBulkCreateResult {
  created: number;
  failed: IBulkCreateFailure[];
}
