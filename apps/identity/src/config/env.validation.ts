// @Type của class-transformer cần Reflect.getMetadata; app có sẵn qua Nest, test chạy riêng file này thì không.
import 'reflect-metadata';
import { plainToInstance, Type } from 'class-transformer';
import {
  IsByteLength,
  IsInt,
  IsNotEmpty,
  Matches,
  Max,
  Min,
  validateSync,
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

// Chuyển env thô thành object của class `Cls` và kiểm tra; sai thì ném một lỗi liệt kê mọi biến sai.
function validate<T extends object>(
  Cls: new () => T,
  raw: Record<string, unknown>,
): T {
  const env = plainToInstance(Cls, raw);
  const errors = validateSync(env);
  if (errors.length > 0) {
    // Chỉ lấy message (có tên biến), không in e.value: chuỗi kết nối chứa mật khẩu DB.
    const lines = errors.flatMap((e) => Object.values(e.constraints ?? {}));
    throw new Error(`Cấu hình môi trường sai:\n- ${lines.join('\n- ')}`);
  }
  return env;
}

// Kiểm env cho app chạy; trả env đã ép kiểu (PORT là số), sai thì ném lỗi.
export const validateEnv = (raw: Record<string, unknown>) =>
  validate(AppEnv, raw);
// Kiểm env cho lệnh seed; trả env hợp lệ, sai thì ném lỗi.
export const validateSeedEnv = (raw: Record<string, unknown>) =>
  validate(SeedEnv, raw);
