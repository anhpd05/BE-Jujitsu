import type { Event, EventStatus } from '../entities/event.entity';

// Trường được sửa trên giải; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined (null là xóa giá trị).
export interface IEventChanges {
  name?: string;
  startTime?: Date;
  locationName?: string;
  locationAddress?: string;
  posterUrl?: string | null;
  status?: EventStatus;
  isPublic?: boolean;
  registrationOpenAt?: Date | null;
  registrationCloseAt?: Date | null;
}

// Dữ liệu tạo giải đã đổi sang kiểu của entity (giờ là Date).
export interface IEventCreateInput {
  name: string;
  startTime: Date;
  locationName?: string;
  locationAddress?: string;
  posterUrl?: string | null;
  status?: EventStatus;
  isPublic?: boolean;
  registrationOpenAt?: Date | null;
  registrationCloseAt?: Date | null;
}

// Bộ lọc danh sách giải; page và limit đã có giá trị mặc định.
export interface IEventListFilter {
  page: number;
  limit: number;
  search?: string;
  status?: EventStatus;
  isPublic?: boolean;
}

// Một giải kèm số hạng mục chưa xóa của giải đó.
export interface IEventWithCategoryCount {
  event: Event;
  categoryCount: number;
}
