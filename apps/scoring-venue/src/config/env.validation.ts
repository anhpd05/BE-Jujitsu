// @Transform của class-transformer cần Reflect.getMetadata; app có sẵn qua Nest, test chạy riêng file này thì không.
import 'reflect-metadata';
import {
  parseEnvNumber,
  validateEnvClass,
} from '@org/configuration/env-validation';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsIP,
  IsNotEmpty,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
} from 'class-validator';
import {
  DESK_CODE_MIN_LENGTH,
  VENUE_KEY_MIN_LENGTH,
} from '../common/constants';

// localhost không có đuôi tên miền (.com) nên tắt require_tld.
const HTTP_URL_OPTIONS = {
  protocols: ['http', 'https'],
  require_protocol: true,
  require_tld: false,
};

// Biến môi trường của scoring-venue; thiếu hoặc sai biến nào thì service không khởi động.
class VenueEnv {
  @Transform(parseEnvNumber)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3006; // không đặt PORT thì dùng 3006

  // Địa chỉ venue nghe: 127.0.0.1 chỉ chính laptop gọi được; 0.0.0.0 để điện thoại, tablet cùng mạng LAN nối vào.
  @IsIP(4, {
    message: 'HOST phải là địa chỉ IPv4, ví dụ 127.0.0.1 hoặc 0.0.0.0',
  })
  HOST = '127.0.0.1';

  // Redis local trên laptop (docker-compose.venue.yml), ví dụ redis://localhost:6390
  @Matches(/^rediss?:\/\/./, {
    message: 'REDIS_URL phải bắt đầu bằng redis:// hoặc rediss://',
  })
  REDIS_URL!: string;

  // Kênh V của writer production, ví dụ https://api.anhpddev.com/api/scoring/venue
  @IsUrl(HTTP_URL_OPTIONS) WRITER_URL!: string;

  // Khóa kênh V gửi writer trong header x-venue-key; lấy từ BE-Jujitsu/.env.scoring-prod, không đưa xuống FE.
  @IsString()
  @MinLength(VENUE_KEY_MIN_LENGTH, {
    message: `VENUE_API_KEY phải dài ít nhất ${VENUE_KEY_MIN_LENGTH} ký tự`,
  })
  VENUE_API_KEY!: string;

  // Mã bàn trọng tài chính nhập để vào màn điều khiển trận.
  @IsString()
  @MinLength(DESK_CODE_MIN_LENGTH, {
    message: `VENUE_DESK_CODE phải dài ít nhất ${DESK_CODE_MIN_LENGTH} ký tự`,
  })
  VENUE_DESK_CODE!: string;

  // Giải laptop này phụ trách. Ngày lấy theo gói trong DAY_PACKAGE_FILE: chấm ngày nào thì `pull` ngày đó.
  @Transform(parseEnvNumber)
  @IsInt()
  @Min(1)
  EVENT_ID!: number;

  // File gói ngày do `node scripts/scoring-venue-local.mjs pull` ghi; đường dẫn tương đối tính từ thư mục chạy lệnh
  // (`nx serve` chạy ở gốc BE-Jujitsu).
  @IsString()
  @IsNotEmpty()
  DAY_PACKAGE_FILE!: string;

  // off: lệnh lên cloud chỉ xếp hàng trong Redis (dev, chấm lại nhiều lần); on: gửi thật lên writer.
  @IsIn(['on', 'off'], { message: "OUTBOX_SEND chỉ nhận 'on' hoặc 'off'" })
  OUTBOX_SEND: 'on' | 'off' = 'off';

  // Origin của FE được gọi API (CORS); cổng 3000 do container mma_fe giữ nên FE dev chạy 3010.
  @IsUrl(HTTP_URL_OPTIONS) CORS_ORIGIN = 'http://localhost:3010';
}

// Kiểm env của scoring-venue; trả env đã ép kiểu (PORT, EVENT_ID là số), sai thì ném lỗi liệt kê mọi biến sai.
export const validateEnv = (raw: Record<string, unknown>) =>
  validateEnvClass(VenueEnv, raw);
