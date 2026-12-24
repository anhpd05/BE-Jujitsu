import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { signCloudinaryParams } from '@org/configuration/cloudinary';
import { CCCD_VIEW_URL_TTL_SECONDS } from '../../common/constants';

// Link ảnh riêng tư Cloudinary: https://res.cloudinary.com/<cloud>/image/authenticated/[s--<chữ ký>--/][v<số>/]<public_id>.<đuôi>
const AUTHENTICATED_IMAGE =
  /^https:\/\/res\.cloudinary\.com\/([^/]+)\/image\/authenticated\/(?:s--[^/]+--\/)?(?:v\d+\/)?(.+)\.([a-z0-9]+)$/i;
// Đoạn chữ ký `s--…--/` Cloudinary gắn vào secure_url của ảnh riêng tư: còn đoạn này thì link mở được mãi.
const DELIVERY_SIGNATURE = /(\/image\/authenticated\/)s--[^/]+--\//;

// Bỏ chữ ký khỏi link ảnh CCCD riêng tư trước khi lưu, để link nằm trong DB không tự mở được ảnh. Link khác (ảnh cũ để
// công khai, null) giữ nguyên.
export function stripCccdSignature<T extends string | null | undefined>(
  url: T,
): T {
  return (url ? url.replace(DELIVERY_SIGNATURE, '$1') : url) as T;
}

// Ảnh CCCD lưu riêng tư trên Cloudinary (type=authenticated). CMS không mở thẳng link đã lưu được nên BE cấp link tải
// qua API download của Cloudinary, có chữ ký và hết hạn sau CCCD_VIEW_URL_TTL_SECONDS. Không bao giờ dùng cho route công khai.
@Injectable()
export class CccdImageService {
  constructor(private readonly config: ConfigService) {}

  // Link xem ảnh cho CMS. Ảnh riêng tư: link tải có chữ ký, hết hạn; ảnh cũ để công khai hoặc link khác: trả nguyên;
  // không có ảnh, hoặc ảnh riêng tư mà thiếu khóa Cloudinary / khác cloud đang cấu hình: null.
  toViewUrl(stored: string | null, nowMs = Date.now()): string | null {
    if (!stored) return null;
    const match = AUTHENTICATED_IMAGE.exec(stored);
    if (!match) return stored;
    const [, cloud, publicId, format] = match;
    const cloudName = this.config.get<string>('CLOUDINARY_CLOUD_NAME');
    const apiKey = this.config.get<string>('CLOUDINARY_API_KEY');
    const apiSecret = this.config.get<string>('CLOUDINARY_API_SECRET');
    if (!apiKey || !apiSecret || cloud !== cloudName) return null;
    const timestamp = Math.floor(nowMs / 1000);
    // Đúng bộ tham số của private_download_url trong SDK Cloudinary (attachment không gửi = mở xem, không tải về).
    const params = {
      public_id: publicId,
      format,
      type: 'authenticated',
      timestamp,
      expires_at: timestamp + CCCD_VIEW_URL_TTL_SECONDS,
    };
    const query = new URLSearchParams({
      ...Object.fromEntries(
        Object.entries(params).map(([key, value]) => [key, String(value)]),
      ),
      api_key: apiKey,
      signature: signCloudinaryParams(params, apiSecret),
    });
    return `https://api.cloudinary.com/v1_1/${cloud}/image/download?${query.toString()}`;
  }
}
