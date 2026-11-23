import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

// Giới hạn trên của TRUST_PROXY_HOPS (số proxy đứng trước app); lớn hơn là cấu hình sai, VPS hiện có tối đa 2.
export const MAX_TRUST_PROXY_HOPS = 5;

// Dùng với @Transform: chuỗi env thành số; chuỗi rỗng giữ nguyên để @IsInt báo lỗi.
// Không dùng @Type(() => Number) vì Number('') là 0: biến để trống sẽ âm thầm thành 0.
export function parseEnvNumber({ value }: { value: unknown }): unknown {
  return typeof value === 'string' && value.trim() !== ''
    ? Number(value)
    : value;
}

// Chuyển env thô thành object của class `EnvClass` rồi kiểm; sai thì ném một lỗi liệt kê mọi biến sai.
// Mỗi app khai class env của mình (decorator class-validator) trong src/config/env.validation.ts rồi gọi hàm này.
export function validateEnvClass<T extends object>(
  EnvClass: new () => T,
  raw: Record<string, unknown>,
): T {
  const env = plainToInstance(EnvClass, raw);
  const errors = validateSync(env);
  if (errors.length > 0) {
    // Chỉ lấy message (có tên biến), không in e.value: chuỗi kết nối chứa mật khẩu DB.
    const lines = errors.flatMap((e) => Object.values(e.constraints ?? {}));
    throw new Error(`Cấu hình môi trường sai:\n- ${lines.join('\n- ')}`);
  }
  return env;
}
