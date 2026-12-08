// @Type của class-transformer cần Reflect.getMetadata; app có sẵn qua Nest, test chạy riêng file này thì không.
import 'reflect-metadata';
import { validateEnvClass } from '@org/configuration/env-validation';
import { Type } from 'class-transformer';
import { IsInt, IsUrl, Matches, Max, Min } from 'class-validator';

// URL nội bộ như http://identity:3001 không có đuôi tên miền (.com) nên tắt require_tld.
const SERVICE_URL_OPTIONS = {
  protocols: ['http', 'https'],
  require_protocol: true,
  require_tld: false,
};

// Biến môi trường của competition; thiếu hoặc sai biến nào thì service không khởi động.
class CompetitionEnv {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3002; // không đặt PORT thì dùng 3002

  @Matches(/^postgres(ql)?:\/\/./, {
    message: 'DATABASE_URL phải bắt đầu bằng postgresql://',
  })
  DATABASE_URL!: string;

  // MongoDB competition_content_db (nội dung: video, thông báo của giải...), ví dụ mongodb://user:pass@host:27019/db?...
  @Matches(/^mongodb(\+srv)?:\/\/./, {
    message: 'MONGO_URL phải bắt đầu bằng mongodb://',
  })
  MONGO_URL!: string;

  // Địa chỉ JWKS của identity, ví dụ http://identity:3001/api/.well-known/jwks.json
  @IsUrl(SERVICE_URL_OPTIONS) JWKS_URL!: string;
}

// Kiểm env của competition; trả env đã ép kiểu (PORT là số), sai thì ném lỗi liệt kê mọi biến sai.
export const validateEnv = (raw: Record<string, unknown>) =>
  validateEnvClass(CompetitionEnv, raw);
