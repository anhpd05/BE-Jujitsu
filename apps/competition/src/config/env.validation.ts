// @Type của class-transformer cần Reflect.getMetadata; app có sẵn qua Nest, test chạy riêng file này thì không.
import 'reflect-metadata';
import {
  parseEnvNumber,
  validateEnvClass,
} from '@org/configuration/env-validation';
import { Transform, Type } from 'class-transformer';
import {
  IsBase64,
  IsBoolean,
  IsInt,
  IsIP,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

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

  // true = gửi thông báo đẩy thật qua Firebase; không đặt hoặc false = chỉ ghi log (máy dev chưa có khóa).
  // Chỉ nhận đúng chữ true/false; giá trị khác giữ nguyên để @IsBoolean báo lỗi thay vì âm thầm thành false.
  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === '' || value === 'false') return false;
    return value === 'true' ? true : value;
  })
  @IsBoolean()
  PUSH_ENABLED = false;

  // Khóa service account Firebase dạng base64 của cả file JSON; VPS điền trong Coolify nên không cần đặt file. Có biến
  // này thì dùng nó, bỏ qua FIREBASE_SERVICE_ACCOUNT_PATH. Chuỗi rỗng (compose truyền khi chưa điền) coi như không đặt.
  @Transform(({ value }: { value: unknown }) =>
    value === '' ? undefined : value,
  )
  @IsOptional()
  @IsBase64(undefined, {
    message: 'FIREBASE_SERVICE_ACCOUNT_BASE64 phải là chuỗi base64',
  })
  FIREBASE_SERVICE_ACCOUNT_BASE64?: string;

  // Đường dẫn file JSON service account của Firebase (máy dev); bắt buộc khi PUSH_ENABLED=true mà không có biến base64.
  @ValidateIf(
    (env: CompetitionEnv) =>
      env.PUSH_ENABLED && !env.FIREBASE_SERVICE_ACCOUNT_BASE64,
  )
  @IsString()
  @MinLength(1, {
    message:
      'PUSH_ENABLED=true cần FIREBASE_SERVICE_ACCOUNT_BASE64 hoặc FIREBASE_SERVICE_ACCOUNT_PATH',
  })
  FIREBASE_SERVICE_ACCOUNT_PATH?: string;

  // Cloudinary lưu ảnh upload từ CMS (cloudinary.com → Settings → API Keys). Không bắt buộc: thiếu thì service vẫn chạy,
  // chỉ POST /admin/uploads/signature trả 503 UPLOAD_NOT_CONFIGURED.
  @IsOptional() @IsString() CLOUDINARY_CLOUD_NAME?: string;
  @IsOptional() @IsString() CLOUDINARY_API_KEY?: string;
  @IsOptional() @IsString() CLOUDINARY_API_SECRET?: string;
}

// Kiểm env của competition; trả env đã ép kiểu (PORT là số), sai thì ném lỗi liệt kê mọi biến sai.
export const validateEnv = (raw: Record<string, unknown>) =>
  validateEnvClass(CompetitionEnv, raw);
