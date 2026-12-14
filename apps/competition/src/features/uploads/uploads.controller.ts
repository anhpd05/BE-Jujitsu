import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { AdminRoute } from '@org/guards/auth.guard';
import { CreateUploadSignatureDto } from './dto/create-upload-signature.dto';
import { UploadsService } from './uploads.service';

// CMS: xin chữ ký tải ảnh lên Cloudinary. Mọi tài khoản nội bộ dùng được vì ảnh nào cũng gắn vào form mà họ đã có quyền sửa.
@Controller('admin/uploads')
export class AdminUploadsController {
  constructor(private readonly uploads: UploadsService) {}

  // Trả chữ ký tải một ảnh (200, không tạo gì ở BE); kind sai thì 400, chưa cấu hình Cloudinary thì 503.
  @AdminRoute('ANY_ADMIN')
  @Post('signature')
  @HttpCode(200)
  signUpload(@Body() dto: CreateUploadSignatureDto) {
    return this.uploads.signImageUpload(dto.kind);
  }
}
