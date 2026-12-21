// @Type của class-transformer cần Reflect.getMetadata; app có sẵn qua Nest, test chạy riêng file này thì không.
import 'reflect-metadata';
import {
  parseEnvNumber,
  validateEnvClass,
} from '@org/configuration/env-validation';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
} from 'class-validator';
import { VENUE_KEY_MIN_LENGTH } from '../common/constants';

// URL nội bộ như http://identity:3001 không có đuôi tên miền (.com) nên tắt require_tld.
const SERVICE_URL_OPTIONS = {
  protocols: ['http', 'https'],
  require_protocol: true,
  require_tld: false,
};

// Biến môi trường của scoring; thiếu hoặc sai biến nào thì service không khởi động.
class ScoringEnv {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3005; // không đặt PORT thì dùng 3005

  // MongoDB scoring_db (phiếu đã duyệt từng hiệp, kết quả trận), ví dụ mongodb://user:pass@host:27019/scoring_db?...
  @Matches(/^mongodb(\+srv)?:\/\/./, {
    message: 'MONGO_URL phải bắt đầu bằng mongodb://',
  })
  MONGO_URL!: string;

  // Địa chỉ JWKS của identity, ví dụ http://identity:3001/api/.well-known/jwks.json
  @IsUrl(SERVICE_URL_OPTIONS) JWKS_URL!: string;

  // RabbitMQ (gửi E1 match.finished). Máy dev: amqp://<user>:<pass>@<IP Tailscale>:5672/dev (để ở BE-Jujitsu/.env gốc,
  // Nx tự nạp; vhost dev để không tranh tin với competition trên VPS); container: amqp://<user>:<pass>@rabbitmq:5672
  @Matches(/^amqps?:\/\/./, {
    message: 'RABBITMQ_URL phải bắt đầu bằng amqp://',
  })
  RABBITMQ_URL!: string;

  // Máy của cổng TCP competition (S1, gói ngày): máy dev 127.0.0.1, container dùng tên service `competition`.
  @Matches(/^[A-Za-z0-9.-]+$/, {
    message: 'COMPETITION_TCP_HOST là tên máy hoặc IP',
  })
  COMPETITION_TCP_HOST = '127.0.0.1';

  @Transform(parseEnvNumber)
  @IsInt()
  @Min(1)
  @Max(65535)
  COMPETITION_TCP_PORT = 4002;

  // Khóa laptop sân gửi trong header x-venue-key. Sinh bằng:
  // node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  @IsString()
  @MinLength(VENUE_KEY_MIN_LENGTH, {
    message: `VENUE_API_KEY phải dài ít nhất ${VENUE_KEY_MIN_LENGTH} ký tự`,
  })
  VENUE_API_KEY!: string;

  // Circuit breaker của S1 (mặc định bật). Chỉ đặt false khi đo so sánh trước/sau trong Docs/thu-nghiem-loi.md.
  // Chỉ nhận đúng chữ true/false; giá trị khác giữ nguyên để @IsBoolean báo lỗi.
  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === '' || value === 'true') return true;
    return value === 'false' ? false : value;
  })
  @IsBoolean()
  S1_CIRCUIT_BREAKER = true;
}

// Kiểm env của scoring; trả env đã ép kiểu (PORT là số), sai thì ném lỗi liệt kê mọi biến sai.
export const validateEnv = (raw: Record<string, unknown>) =>
  validateEnvClass(ScoringEnv, raw);
