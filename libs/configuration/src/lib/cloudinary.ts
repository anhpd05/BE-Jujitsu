import { createHash } from 'node:crypto';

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
