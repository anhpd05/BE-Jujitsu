// @Transform của class-transformer cần Reflect.getMetadata; app có sẵn qua Nest, test chạy riêng file này thì không.
import 'reflect-metadata';
import {
  parseEnvNumber,
  validateEnvClass,
} from '@org/configuration/env-validation';
import { Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsIn,
  IsInt,
  IsIP,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  DESK_CODE_MIN_LENGTH,
  MAX_COMPETITION_DAY,
  VENUE_KEY_MIN_LENGTH,
} from '../common/constants';

// localhost không có đuôi tên miền (.com) nên tắt require_tld.
const HTTP_URL_OPTIONS = {
  protocols: ['http', 'https'],
  require_protocol: true,
  require_tld: false,
};
// Origin = giao thức + tên miền (+ cổng), không có '/' cuối; trình duyệt gửi đúng dạng này trong header Origin.
const ORIGIN_PATTERN = /^https?:\/\/[^/]+$/;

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

  // Giải venue này phụ trách.
  @Transform(parseEnvNumber)
  @IsInt()
  @Min(1)
  EVENT_ID!: number;

  // Venue trên VPS: ngày thi đấu cần chấm; venue tự kéo gói ngày (EVENT_ID, EVENT_DAY) từ writer lúc khởi động.
  // Laptop sân để trống và dùng DAY_PACKAGE_FILE. Chuỗi rỗng coi như không đặt.
  @Transform(({ value }: { value: unknown }) =>
    value === '' ? undefined : parseEnvNumber({ value }),
  )
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_COMPETITION_DAY)
  EVENT_DAY?: number;

  // Laptop sân: file gói ngày do `node scripts/scoring-venue-local.mjs pull` ghi (chấm ngày nào thì pull ngày đó);
  // đường dẫn tương đối tính từ thư mục chạy lệnh (`nx serve` chạy ở gốc BE-Jujitsu). Bắt buộc khi không có EVENT_DAY.
  @ValidateIf((env: VenueEnv) => env.EVENT_DAY === undefined)
  @IsString()
  @IsNotEmpty({
    message:
      'Đặt DAY_PACKAGE_FILE (laptop sân) hoặc EVENT_DAY (venue trên VPS tự kéo gói ngày)',
  })
  DAY_PACKAGE_FILE?: string;

  // off: lệnh lên cloud chỉ xếp hàng trong Redis (dev, chấm lại nhiều lần); on: gửi thật lên writer.
  @IsIn(['on', 'off'], { message: "OUTBOX_SEND chỉ nhận 'on' hoặc 'off'" })
  OUTBOX_SEND: 'on' | 'off' = 'off';

  // Origin của FE được gọi API và nối socket, cách nhau dấu phẩy: "https://anhpddev.com,http://localhost:3010".
  // Cổng 3000 do container mma_fe giữ nên FE dev chạy 3010.
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.split(',').map((origin) => origin.trim())
      : value,
  )
  @ArrayNotEmpty({ message: 'CORS_ORIGIN phải có ít nhất một origin' })
  @Matches(ORIGIN_PATTERN, {
    each: true,
    message:
      'CORS_ORIGIN: mỗi origin có dạng http(s)://ten-mien[:cổng] (không có / ở cuối)',
  })
  CORS_ORIGIN: string[] = ['http://localhost:3010'];
}

// Kiểm env của scoring-venue; trả env đã ép kiểu (PORT, EVENT_ID là số), sai thì ném lỗi liệt kê mọi biến sai.
// Đặt cả DAY_PACKAGE_FILE lẫn EVENT_DAY thì không rõ lấy gói ở đâu, nên từ chối.
export const validateEnv = (raw: Record<string, unknown>) => {
  const env = validateEnvClass(VenueEnv, raw);
  if (env.EVENT_DAY !== undefined && env.DAY_PACKAGE_FILE)
    throw new Error(
      'Cấu hình môi trường sai:\n- Chỉ đặt một trong DAY_PACKAGE_FILE (laptop sân) hoặc EVENT_DAY (venue trên VPS)',
    );
  return env;
};
