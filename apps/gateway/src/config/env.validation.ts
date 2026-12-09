// @Type của class-transformer cần Reflect.getMetadata; app có sẵn qua Nest, test chạy riêng file này thì không.
import 'reflect-metadata';
import {
  MAX_TRUST_PROXY_HOPS,
  parseEnvNumber,
  validateEnvClass,
} from '@org/configuration/env-validation';
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsInt,
  IsUrl,
  Matches,
  Max,
  Min,
} from 'class-validator';

// URL nội bộ như http://identity:3001 không có đuôi tên miền (.com) nên tắt require_tld.
const SERVICE_URL_OPTIONS = {
  protocols: ['http', 'https'],
  require_protocol: true,
  require_tld: false,
};
// Origin = giao thức + tên miền (+ cổng), không có '/' cuối; trình duyệt gửi đúng dạng này trong header Origin.
const ORIGIN_PATTERN = /^https?:\/\/[^/]+$/;

// Biến môi trường của gateway; thiếu hoặc sai biến nào thì gateway không khởi động.
class GatewayEnv {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT!: number;

  @IsUrl(SERVICE_URL_OPTIONS) IDENTITY_URL!: string;
  @IsUrl(SERVICE_URL_OPTIONS) COMPETITION_URL!: string;
  @IsUrl(SERVICE_URL_OPTIONS) COMMERCE_URL!: string;
  @IsUrl(SERVICE_URL_OPTIONS) SCORING_URL!: string;
  // Địa chỉ JWKS của identity, ví dụ http://identity:3001/api/.well-known/jwks.json
  @IsUrl(SERVICE_URL_OPTIONS) JWKS_URL!: string;

  // "https://anhpddev.com,http://localhost:3000" → mảng origin được gọi API kèm cookie.
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.split(',').map((origin) => origin.trim())
      : value,
  )
  @ArrayNotEmpty({ message: 'CORS_ORIGINS phải có ít nhất một origin' })
  @Matches(ORIGIN_PATTERN, {
    each: true,
    message:
      'CORS_ORIGINS: mỗi origin có dạng https://ten-mien (không có / ở cuối)',
  })
  CORS_ORIGINS!: string[];

  // Số proxy của mình đứng trước gateway (VPS: Traefik = 1; máy dev: 0); dùng để đọc IP thật từ X-Forwarded-For.
  @Transform(parseEnvNumber)
  @IsInt()
  @Min(0)
  @Max(MAX_TRUST_PROXY_HOPS)
  TRUST_PROXY_HOPS!: number;
}

// Kiểm env của gateway; trả env đã ép kiểu (số, mảng origin), sai thì ném lỗi liệt kê mọi biến sai.
export const validateGatewayEnv = (raw: Record<string, unknown>) =>
  validateEnvClass(GatewayEnv, raw);
