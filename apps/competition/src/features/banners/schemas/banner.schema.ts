import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { Types } from 'mongoose';
import {
  BANNER_LINK_MAX_LENGTH,
  BANNER_TITLE_MAX_LENGTH,
  IMAGE_URL_MAX_LENGTH,
} from '../../../common/constants';

// Một banner trên trang chủ app/web, lưu ở Mongo competition_content_db như video và thông báo. Ảnh nằm ở Cloudinary
// (thư mục vimma/banners), BE chỉ lưu link. timestamps tự ghi createdAt/updatedAt; deletedAt là xóa mềm.
@Schema({ collection: 'banners', timestamps: true })
export class Banner {
  @Prop({ required: true, maxlength: BANNER_TITLE_MAX_LENGTH })
  title!: string;

  @Prop({ required: true, maxlength: IMAGE_URL_MAX_LENGTH })
  imageUrl!: string;

  // Bấm banner thì mở link này (https://… hoặc /giai/:id, /vdv/:id, /cua-hang, /video); null là banner không bấm được.
  @Prop({ type: String, default: null, maxlength: BANNER_LINK_MAX_LENGTH })
  linkUrl!: string | null;

  // Thứ tự hiển thị 0..n-1, nhỏ trước; service tự đánh lại khi thêm, đổi vị trí hoặc xóa.
  @Prop({ default: 0 })
  displayOrder!: number;

  // false = ẩn khỏi app/web; CMS vẫn thấy.
  @Prop({ default: true })
  isActive!: boolean;

  // Khoảng thời gian hiện (không bắt buộc): null ở startsAt là hiện ngay, null ở endsAt là không hết hạn.
  @Prop({ type: Date, default: null })
  startsAt!: Date | null;

  @Prop({ type: Date, default: null })
  endsAt!: Date | null;

  // Xóa mềm: khác null là đã xóa; mọi truy vấn của service lọc deletedAt: null.
  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

// Một banner đọc từ Mongo bằng lean(): object thường kèm _id và 2 mốc giờ do timestamps ghi.
export type BannerRecord = Banner & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export const BannerSchema = SchemaFactory.createForClass(Banner);
// CMS và API public đều lấy banner chưa xóa theo thứ tự hiển thị.
BannerSchema.index({ deletedAt: 1, displayOrder: 1 });
