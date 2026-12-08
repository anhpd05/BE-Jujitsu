import type { Discipline } from '../entities/discipline.entity';

// Trường được sửa trên loại hình; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined.
export interface IDisciplineChanges {
  code?: string;
  name?: string;
  shortCode?: string;
  description?: string;
  displayOrder?: number;
  roundCount?: number;
  roundSeconds?: number;
  isActive?: boolean;
}

// Một loại hình kèm số hạng mục chưa xóa đang dùng nó (ở mọi giải).
export interface IDisciplineWithUsage {
  discipline: Discipline;
  usedBy: number;
}
