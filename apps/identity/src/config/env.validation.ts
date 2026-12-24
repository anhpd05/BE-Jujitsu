// @Type của class-transformer cần Reflect.getMetadata; app có sẵn qua Nest, test chạy riêng file này thì không.
import 'reflect-metadata';
import {
  MAX_TRUST_PROXY_HOPS,
  parseEnvNumber,
  validateEnvClass,
} from '@org/configuration/env-validation';
import { Transform, Type } from 'class-transformer';
import {
  IsByteLength,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';

class DbEnv {
  @Matches(/^postgres(ql)?:\/\/./, {
    message: 'DATABASE_URL phải bắt đầu bằng postgresql://',
  })
  DATABASE_URL!: string;
}

// Biến cho app chạy (nx serve identity, container trên VPS).
class AppEnv extends DbEnv {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3001; // không đặt PORT thì dùng 3001

  @Matches(/^rediss?:\/\/./, {
    message: 'REDIS_URL phải bắt đầu bằng redis://',
  })
  REDIS_URL!: string;

  @IsNotEmpty() JWT_PRIVATE_KEY_PATH!: string;
  @IsNotEmpty() JWT_PUBLIC_KEY_PATH!: string;

  @Matches(/^[0-9a-f]{64}$/, {
    message:
      'REFRESH_TOKEN_HMAC_KEY phải là 64 ký tự hex (openssl rand -hex 32)',
  })
  REFRESH_TOKEN_HMAC_KEY!: string;

  // Số proxy của mình đứng trước identity (VPS: Traefik + gateway = 2; máy dev: gateway = 1). Bắt buộc:
  // đặt sai thì khóa đăng nhập theo email + IP đọc nhầm IP (mọi người chung IP gateway, hoặc tin IP client tự ghi).
  @Transform(parseEnvNumber)
  @IsInt()
  @Min(0)
  @Max(MAX_TRUST_PROXY_HOPS)
  TRUST_PROXY_HOPS!: number;

  // Cloudinary lưu ảnh đại diện của fan (cloudinary.com → Settings → API Keys). Không bắt buộc: thiếu thì service vẫn
  // chạy, chỉ xin chữ ký tải ảnh và lưu ảnh mới trả 503 UPLOAD_NOT_CONFIGURED.
  @IsOptional() @IsString() CLOUDINARY_CLOUD_NAME?: string;
  @IsOptional() @IsString() CLOUDINARY_API_KEY?: string;
  @IsOptional() @IsString() CLOUDINARY_API_SECRET?: string;
}

// Biến cho lệnh seed: chỉ cần DB và tài khoản SUPER_ADMIN, không cần JWT/Redis.
class SeedEnv extends DbEnv {
  @Matches(/@/, { message: 'SEED_SUPER_ADMIN_EMAIL không phải email' })
  SEED_SUPER_ADMIN_EMAIL!: string;

  // bcrypt chỉ dùng 72 byte đầu; đếm BYTE chứ không phải ký tự.
  @IsByteLength(1, 72, {
    message: 'SEED_SUPER_ADMIN_PASSWORD phải dài 1-72 byte',
  })
  SEED_SUPER_ADMIN_PASSWORD!: string;
}

// Kiểm env cho app chạy; trả env đã ép kiểu (PORT là số), sai thì ném lỗi.
export const validateEnv = (raw: Record<string, unknown>) =>
  validateEnvClass(AppEnv, raw);
// Kiểm env cho lệnh seed; trả env hợp lệ, sai thì ném lỗi.
export const validateSeedEnv = (raw: Record<string, unknown>) =>
  validateEnvClass(SeedEnv, raw);
