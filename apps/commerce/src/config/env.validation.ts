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
  Validate,
  type ValidationArguments,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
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

// SEPAY_SECRET_KEY phải cùng môi trường với SEPAY_ENV: spsk_live_ → production, spsk_test_ → sandbox. Key không có hai
// tiền tố này thì không kiểm (SePay đổi định dạng key cũng không chặn nhầm). Thông báo lỗi không in giá trị key.
@ValidatorConstraint({ name: 'sepayKeyMatchesEnv' })
class SepayKeyMatchesEnv implements ValidatorConstraintInterface {
  validate(key: unknown, args: ValidationArguments): boolean {
    const env = 'SEPAY_ENV' in args.object ? args.object.SEPAY_ENV : undefined;
    if (typeof key !== 'string') return true;
    if (key.startsWith('spsk_live_')) return env === 'production';
    if (key.startsWith('spsk_test_')) return env === 'sandbox';
    return true;
  }

  defaultMessage(): string {
    return 'SEPAY_SECRET_KEY không khớp SEPAY_ENV: key spsk_live_… cần SEPAY_ENV=production, spsk_test_… cần sandbox';
  }
}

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
  // ví dụ https://api.anhpddev.com hoặc URL tunnel khi thử ở máy dev.
  @IsUrl(SERVICE_URL_OPTIONS) PUBLIC_API_URL!: string;

  // Bắt buộc, không mặc định: quên đặt với key LIVE thì form gửi nhầm sang sandbox và job tra nhầm môi trường.
  @IsIn(SEPAY_ENVIRONMENTS, {
    message: 'SEPAY_ENV phải là sandbox hoặc production',
  })
  SEPAY_ENV!: SepayEnvironment;

  // MERCHANT ID và SECRET KEY lấy ở my.sepay.vn → Cổng thanh toán → Cấu hình → Thông tin đơn vị.
  @IsString()
  @MinLength(1, { message: 'Thiếu SEPAY_MERCHANT_ID' })
  SEPAY_MERCHANT_ID!: string;

  // Khóa ký form thanh toán và gọi API tra đơn: spsk_test_… ở sandbox, spsk_live_… ở production.
  @IsString()
  @MinLength(1, { message: 'Thiếu SEPAY_SECRET_KEY' })
  @Validate(SepayKeyMatchesEnv)
  SEPAY_SECRET_KEY!: string;

  // Secret IPN tự đặt ở my.sepay.vn → Cổng thanh toán → Cấu hình → IPN; SePay gửi lại trong header X-Secret-Key.
  @IsString()
  @MinLength(16, { message: 'SEPAY_IPN_SECRET phải có ít nhất 16 ký tự' })
  SEPAY_IPN_SECRET!: string;
}

// Kiểm env của commerce; trả env đã ép kiểu (PORT là số), sai thì ném lỗi liệt kê mọi biến sai.
export const validateEnv = (raw: Record<string, unknown>) =>
  validateEnvClass(CommerceEnv, raw);
