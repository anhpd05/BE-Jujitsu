import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { Types } from 'mongoose';
import {
  ANNOUNCEMENT_BODY_MAX_LENGTH,
  ANNOUNCEMENT_TITLE_MAX_LENGTH,
  IMAGE_URL_MAX_LENGTH,
} from '../../../common/constants';

// Loại thông báo (khớp nhãn trên CMS): lịch hoạt động, kết quả, thông báo chung, điều lệ.
export const ANNOUNCEMENT_TYPES = [
  'SCHEDULE',
  'RESULT',
  'GENERAL',
  'RULE',
] as const;
export type AnnouncementType = (typeof ANNOUNCEMENT_TYPES)[number];

// Trạng thái gửi thông báo đẩy: chưa gửi, đã gửi (không gửi lại), gửi lỗi (BTC bấm gửi lại).
export const PUSH_STATUSES = ['NONE', 'SENT', 'FAILED'] as const;
export type PushStatus = (typeof PUSH_STATUSES)[number];

// Một thông báo của giải do BTC soạn, lưu ở Mongo competition_content_db (nội dung của competition, theo thiết kế
// Docs/archive/02-du-lieu-tung-service.md). Giải nằm ở Postgres nên chỉ lưu eventId, không có khóa ngoại thật.
// timestamps tự ghi createdAt/updatedAt; deletedAt là xóa mềm như TimestampedEntity bên Postgres.
@Schema({ collection: 'announcements', timestamps: true })
export class Announcement {
  @Prop({ required: true })
  eventId!: number;

  @Prop({ type: String, enum: ANNOUNCEMENT_TYPES, default: 'GENERAL' })
  type!: AnnouncementType;

  @Prop({ required: true, maxlength: ANNOUNCEMENT_TITLE_MAX_LENGTH })
  title!: string;

  @Prop({ default: '', maxlength: ANNOUNCEMENT_BODY_MAX_LENGTH })
  body!: string;

  // Chỉ lưu đường dẫn ảnh; chưa có endpoint upload.
  @Prop({ type: String, default: null, maxlength: IMAGE_URL_MAX_LENGTH })
  imageUrl!: string | null;

  // Gắn tùy chọn với VĐV, trận của giải (id Postgres). Thông báo cũ trong DB chưa có hai trường này (đọc ra undefined).
  @Prop({ type: Number, default: null })
  athleteId?: number | null;

  @Prop({ type: Number, default: null })
  matchId?: number | null;

  // Thứ tự hiển thị trong giải, nhỏ trước; service đánh lại 0..n-1 mỗi khi thêm, xóa, đổi vị trí.
  @Prop({ default: 0 })
  displayOrder!: number;

  // false = lưu ẩn: fan không thấy và không gửi thông báo đẩy được.
  @Prop({ default: true })
  isVisible!: boolean;

  @Prop({ type: String, enum: PUSH_STATUSES, default: 'NONE' })
  pushStatus!: PushStatus;

  // Lần gửi thông báo đẩy gần nhất (thành công hoặc lỗi); null = chưa gửi lần nào.
  @Prop({ type: Date, default: null })
  pushedAt!: Date | null;

  // Xóa mềm: khác null là đã xóa; mọi truy vấn của service lọc deletedAt: null.
  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

// Một thông báo đọc từ Mongo bằng lean(): object thường kèm _id và 2 mốc giờ do timestamps ghi.
export type AnnouncementRecord = Announcement & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export const AnnouncementSchema = SchemaFactory.createForClass(Announcement);
// Màn CMS và app đều lấy thông báo theo giải, sắp theo thứ tự hiển thị.
AnnouncementSchema.index({ eventId: 1, deletedAt: 1, displayOrder: 1 });
