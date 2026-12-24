import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { signCloudinaryParams } from '@org/configuration/cloudinary';
import {
  AVATAR_ALLOWED_FORMATS,
  AVATAR_FOLDER,
  AVATAR_MAX_BYTES,
} from '../../common/constants';
import type { IAvatarUploadSignature } from './types/auth.types';

// Phần sau `/image/upload/` của secure_url: v<số>/<public_id>.<đuôi>
const UPLOADED_IMAGE_PATH = /^v\d+\/(.+)\.([a-z]+)$/;

// Ảnh đại diện của fan nằm ở Cloudinary, app tải thẳng lên; BE chỉ ký yêu cầu tải và kiểm link app gửi về.
// Mỗi fan đúng một ảnh (public_id là id fan): ảnh mới đè ảnh cũ nên Cloudinary không tích ảnh thừa.
@Injectable()
export class AvatarService {
  constructor(private readonly config: ConfigService) {}

  // Ký yêu cầu tải ảnh đại diện của fan `userId`; chưa đặt khóa Cloudinary thì 503 UPLOAD_NOT_CONFIGURED.
  signUpload(userId: string, nowMs = Date.now()): IAvatarUploadSignature {
    const apiKey = this.requireConfig('CLOUDINARY_API_KEY');
    const apiSecret = this.requireConfig('CLOUDINARY_API_SECRET');
    const cloudName = this.requireConfig('CLOUDINARY_CLOUD_NAME');
    // Mọi tham số đều được ký nên app không đổi được thư mục, đuôi file hay ghi vào ảnh của fan khác.
    const signed = {
      allowed_formats: AVATAR_ALLOWED_FORMATS,
      folder: AVATAR_FOLDER,
      overwrite: 'true',
      public_id: userId,
      timestamp: Math.floor(nowMs / 1000),
    };
    return {
      upload_url: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
      api_key: apiKey,
      ...signed,
      signature: signCloudinaryParams(signed, apiSecret),
      max_bytes: AVATAR_MAX_BYTES,
    };
  }

  // Chỉ nhận secure_url của chính ảnh fan `userId` trên cloud của mình; link khác thì 400 INVALID_AVATAR_URL.
  assertOwnUrl(userId: string, url: string): void {
    const cloudName = this.requireConfig('CLOUDINARY_CLOUD_NAME');
    const prefix = `https://res.cloudinary.com/${cloudName}/image/upload/`;
    const match = url.startsWith(prefix)
      ? UPLOADED_IMAGE_PATH.exec(url.slice(prefix.length))
      : null;
    if (
      match?.[1] !== `${AVATAR_FOLDER}/${userId}` ||
      !AVATAR_ALLOWED_FORMATS.split(',').includes(match[2])
    ) {
      throw new BadRequestException('INVALID_AVATAR_URL');
    }
  }

  // Đọc một biến Cloudinary; chưa đặt hoặc để trống thì 503 UPLOAD_NOT_CONFIGURED.
  private requireConfig(key: string): string {
    const value = this.config.get<string>(key);
    if (!value) throw new ServiceUnavailableException('UPLOAD_NOT_CONFIGURED');
    return value;
  }
}
