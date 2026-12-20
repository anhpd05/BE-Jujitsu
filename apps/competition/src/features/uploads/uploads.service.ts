import { createHash } from 'node:crypto';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CCCD_UPLOAD_TYPE,
  UPLOAD_ALLOWED_FORMATS,
  UPLOAD_FOLDERS,
  UPLOAD_MAX_BYTES,
  type UploadKind,
} from '../../common/constants';
import type { IUploadSignature } from './types/uploads.types';

// Cấp chữ ký để FE tải ảnh thẳng lên Cloudinary (signed upload); BE không nhận file, chỉ giữ API secret.
@Injectable()
export class UploadsService {
  constructor(private readonly config: ConfigService) {}

  // Ký yêu cầu tải ảnh loại `kind` lên thư mục tương ứng; chưa đặt khóa Cloudinary thì 503 UPLOAD_NOT_CONFIGURED.
  signImageUpload(kind: UploadKind, nowMs = Date.now()): IUploadSignature {
    const cloudName = this.config.get<string>('CLOUDINARY_CLOUD_NAME');
    const apiKey = this.config.get<string>('CLOUDINARY_API_KEY');
    const apiSecret = this.config.get<string>('CLOUDINARY_API_SECRET');
    if (!cloudName || !apiKey || !apiSecret) {
      throw new ServiceUnavailableException('UPLOAD_NOT_CONFIGURED');
    }
    const timestamp = Math.floor(nowMs / 1000);
    const folder = UPLOAD_FOLDERS[kind];
    // Ảnh CCCD tải lên dạng riêng tư: type nằm trong tham số được ký nên FE không bỏ được.
    const type = kind === 'athlete_cccd' ? CCCD_UPLOAD_TYPE : undefined;
    const signed = {
      allowed_formats: UPLOAD_ALLOWED_FORMATS,
      folder,
      timestamp,
      ...(type ? { type } : {}),
    };
    return {
      upload_url: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
      api_key: apiKey,
      ...signed,
      signature: signCloudinaryParams(signed, apiSecret),
      max_bytes: UPLOAD_MAX_BYTES,
    };
  }
}

// Chữ ký Cloudinary: sắp tham số theo tên, nối `tên=giá trị` bằng "&", thêm API secret ngay sau rồi băm SHA-1 (hex).
export function signCloudinaryParams(
  params: Record<string, string | number>,
  apiSecret: string,
): string {
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return createHash('sha1')
    .update(toSign + apiSecret)
    .digest('hex');
}
