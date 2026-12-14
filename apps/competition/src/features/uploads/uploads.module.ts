import { Module } from '@nestjs/common';
import { AdminUploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';

// Ảnh của CMS lưu ở Cloudinary: module này chỉ ký yêu cầu tải lên, không có bảng hay collection riêng.
@Module({
  controllers: [AdminUploadsController],
  providers: [UploadsService],
})
export class UploadsModule {}
