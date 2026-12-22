import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { Types } from 'mongoose';
import {
  VIDEO_CATEGORY_MAX_LENGTH,
  VIDEO_TITLE_MAX_LENGTH,
  VIDEO_URL_MAX_LENGTH,
} from '../../../common/constants';

// Một video YouTube do BTC đăng, lưu ở Mongo competition_content_db (nội dung của competition). Video phát bằng player
// YouTube nhúng nên chỉ lưu link, không lưu file. Giải, VĐV nằm ở Postgres nên chỉ lưu id, không có khóa ngoại thật.
// timestamps tự ghi createdAt/updatedAt; deletedAt là xóa mềm như TimestampedEntity bên Postgres.
@Schema({ collection: 'videos', timestamps: true })
export class Video {
  @Prop({ required: true, maxlength: VIDEO_TITLE_MAX_LENGTH })
  title!: string;

  @Prop({ required: true, maxlength: VIDEO_URL_MAX_LENGTH })
  url!: string;

  // Nhóm video để lọc trên CMS và app (Highlight, Phỏng vấn...); chuỗi rỗng là chưa phân nhóm.
  @Prop({ default: '', maxlength: VIDEO_CATEGORY_MAX_LENGTH })
  category!: string;

  // Thứ tự hiển thị, nhỏ trước.
  @Prop({ default: 0 })
  displayOrder!: number;

  // Video nổi bật: app đưa lên đầu trang.
  @Prop({ default: false })
  isFeatured!: boolean;

  // false = ẩn khỏi app; CMS vẫn thấy.
  @Prop({ default: true })
  isActive!: boolean;

  // Lượt xem tính trên app; CMS chỉ đọc.
  @Prop({ default: 0 })
  viewCount!: number;

  // Gắn tùy chọn với giải / VĐV (id Postgres) và trận (id trận Postgres, lưu dạng chuỗi; đọc bằng matchIdOf).
  @Prop({ type: Number, default: null })
  eventId!: number | null;

  @Prop({ type: Number, default: null })
  athleteId!: number | null;

  @Prop({ type: String, default: null, maxlength: 50 })
  matchId!: string | null;

  // Xóa mềm: khác null là đã xóa; mọi truy vấn của service lọc deletedAt: null.
  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

// Một video đọc từ Mongo bằng lean(): object thường kèm _id và 2 mốc giờ do timestamps ghi.
export type VideoRecord = Video & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export const VideoSchema = SchemaFactory.createForClass(Video);
// Màn CMS lấy video theo thứ tự hiển thị, mới đăng trước khi bằng thứ tự.
VideoSchema.index({ deletedAt: 1, displayOrder: 1, createdAt: -1 });
