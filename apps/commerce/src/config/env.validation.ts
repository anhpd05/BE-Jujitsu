// @Type của class-transformer cần Reflect.getMetadata; app có sẵn qua Nest, test chạy riêng file này thì không.
import 'reflect-metadata';
import { validateEnvClass } from '@org/configuration/env-validation';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
} from 'class-validator';

// URL nội bộ như http://identity:3001 không có đuôi tên miền (.com) nên tắt require_tld.
const SERVICE_URL_OPTIONS = {
  protocols: ['http', 'https'],
  require_protocol: true,
  require_tld: false,
};

// Môi trường cổng thanh toán SePay: sandbox (thử) hoặc production (tiền thật).
export const SEPAY_ENVIRONMENTS = ['sandbox', 'production'] as const;
export type SepayEnvironment = (typeof SEPAY_ENVIRONMENTS)[number];

// Biến môi trường của commerce; thiếu hoặc sai biến nào thì service không khởi động.
class CommerceEnv {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3004; // không đặt PORT thì dùng 3004

  @Matches(/^postgres(ql)?:\/\/./, {
    message: 'DATABASE_URL phải bắt đầu bằng postgresql://',
  })
  DATABASE_URL!: string;

  // Redis của commerce (giỏ hàng của fan), ví dụ redis://redis-commerce:6379; không mật khẩu theo hạ tầng nhóm.
  @Matches(/^rediss?:\/\/./, {
    message: 'REDIS_URL phải bắt đầu bằng redis://',
  })
  REDIS_URL!: string;

  // Địa chỉ JWKS của identity, ví dụ http://identity:3001/api/.well-known/jwks.json
  @IsUrl(SERVICE_URL_OPTIONS) JWKS_URL!: string;

  // Địa chỉ công khai của API (gateway), dùng dựng success_url/error_url/cancel_url gửi cho SePay,
  // ví dụ https://api.aixstar.bond hoặc URL tunnel khi thử ở máy dev.
  @IsUrl(SERVICE_URL_OPTIONS) PUBLIC_API_URL!: string;

  @IsIn(SEPAY_ENVIRONMENTS)
  SEPAY_ENV: SepayEnvironment = 'sandbox';

  // MERCHANT ID và SECRET KEY lấy ở my.sepay.vn → Cổng thanh toán → Cấu hình → Thông tin đơn vị.
  @IsString()
  @MinLength(1, { message: 'Thiếu SEPAY_MERCHANT_ID' })
  SEPAY_MERCHANT_ID!: string;

  // Khóa ký form thanh toán và gọi API tra đơn (spsk_test_… ở sandbox).
  @IsString()
  @MinLength(1, { message: 'Thiếu SEPAY_SECRET_KEY' })
  SEPAY_SECRET_KEY!: string;

  // Secret IPN tự đặt ở my.sepay.vn → Cổng thanh toán → Cấu hình → IPN; SePay gửi lại trong header X-Secret-Key.
  @IsString()
  @MinLength(16, { message: 'SEPAY_IPN_SECRET phải có ít nhất 16 ký tự' })
  SEPAY_IPN_SECRET!: string;
}

// Kiểm env của commerce; trả env đã ép kiểu (PORT là số), sai thì ném lỗi liệt kê mọi biến sai.
export const validateEnv = (raw: Record<string, unknown>) =>
  validateEnvClass(CommerceEnv, raw);
