import { Module } from '@nestjs/common';
import { CccdImageService } from './cccd-image.service';
import { AdminUploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';

// Ảnh của CMS lưu ở Cloudinary: module này chỉ ký yêu cầu tải lên và link xem ảnh CCCD riêng tư, không có bảng hay
// collection riêng. Export CccdImageService cho athletes, registrations trả link xem ảnh CCCD.
@Module({
  controllers: [AdminUploadsController],
  providers: [UploadsService, CccdImageService],
  exports: [CccdImageService],
})
export class UploadsModule {}
