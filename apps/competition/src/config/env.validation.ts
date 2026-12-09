// @Type của class-transformer cần Reflect.getMetadata; app có sẵn qua Nest, test chạy riêng file này thì không.
import 'reflect-metadata';
import {
  parseEnvNumber,
  validateEnvClass,
} from '@org/configuration/env-validation';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsIP, IsUrl, Matches, Max, Min } from 'class-validator';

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

  // Host của cổng TCP (S1, gói ngày): máy dev 127.0.0.1; container 0.0.0.0 để container khác gọi được. Cổng này không
  // có xác thực: không publish ra host.
  @IsIP() TCP_HOST = '127.0.0.1';

  @Transform(parseEnvNumber)
  @IsInt()
  @Min(1)
  @Max(65535)
  TCP_PORT = 4002;

  // RabbitMQ (E1). Máy dev: amqp://<user>:<pass>@<IP Tailscale>:5672 (để ở BE-Jujitsu/.env gốc, Nx tự nạp);
  // container: amqp://<user>:<pass>@rabbitmq:5672
  @Matches(/^amqps?:\/\/./, {
    message: 'RABBITMQ_URL phải bắt đầu bằng amqp://',
  })
  RABBITMQ_URL!: string;
}

// Kiểm env của competition; trả env đã ép kiểu (PORT là số), sai thì ném lỗi liệt kê mọi biến sai.
export const validateEnv = (raw: Record<string, unknown>) =>
  validateEnvClass(CompetitionEnv, raw);
