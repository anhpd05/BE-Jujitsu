// Bảng (entity) không khai ở đây: module nào dùng thì TypeOrmModule.forFeature([User]) trong module đó.
import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import type { DataSourceOptions } from 'typeorm';

// 3 máy dev x 3 service x 5 = 45 kết nối vào DB chung, còn dư so với max_connections 100.
const POOL_SIZE = 5;
// DB chưa lên lúc khởi động: thử 5 lần cách nhau 2 giây rồi dừng app (mặc định của Nest chờ ~30 giây).
const RETRY_ATTEMPTS = 5;
const RETRY_DELAY_MS = 2000;
// pg mặc định chờ vô hạn: sai host hoặc bị firewall chặn thì app treo.
const CONNECT_TIMEOUT_MS = 5000;

// Dùng cho cả app (qua hàm bên dưới) và script CLI/seed chạy ngoài NestJS.
// entities/migrations khai tường minh, không dùng glob vì webpack gộp code vào một file.
export function buildTypeOrmOptions(
  databaseUrl: string,
  parts: {
    entities?: NonNullable<DataSourceOptions['entities']>;
    migrations?: NonNullable<DataSourceOptions['migrations']>;
  } = {},
): DataSourceOptions {
  return {
    type: 'postgres',
    url: databaseUrl,
    entities: parts.entities ?? [],
    migrations: parts.migrations ?? [],
    synchronize: false, // DB dùng chung: không tự sửa bảng theo entity trên máy một người
    migrationsRun: false, // có migration thì chạy tay, không chạy lúc app khởi động
    extra: { max: POOL_SIZE, connectionTimeoutMillis: CONNECT_TIMEOUT_MS },
  };
}

export function buildTypeOrmModuleOptions(
  databaseUrl: string,
): TypeOrmModuleOptions {
  return {
    ...buildTypeOrmOptions(databaseUrl),
    autoLoadEntities: true, // entity khai ở forFeature tự đăng ký với kết nối
    retryAttempts: RETRY_ATTEMPTS,
    retryDelay: RETRY_DELAY_MS,
  };
}
