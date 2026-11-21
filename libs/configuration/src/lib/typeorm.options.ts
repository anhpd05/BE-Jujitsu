// CÔNG THỨC KẾT NỐI POSTGRESQL — dùng ở bước ③ (app.module.ts) của identity, competition, commerce
//
//   app.module.ts
//     TypeOrmModule.forRootAsync({
//       inject: [ConfigService],
//       useFactory: (config) => buildTypeOrmModuleOptions(config.getOrThrow('DATABASE_URL')),
//     })                                          ↑ nhận DATABASE_URL ĐÃ KIỂM ở bước ②, không tự đọc .env
//
// Bảng (entity) KHÔNG khai ở đây: lib không chứa entity (rules/tao-lib.md, R4).
// Module nào dùng bảng thì TypeOrmModule.forFeature([User]) trong module đó; autoLoadEntities lo phần đăng ký.
import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import type { DataSourceOptions } from 'typeorm';

// Pool 5 kết nối mỗi service: 3 máy dev x 3 service x 5 = 45 kết nối vào DB chung trên VPS, còn dư so với max_connections 100.
const POOL_SIZE = 5;

// DB chưa lên lúc khởi động: thử tối đa 5 lần (tính cả lần đầu), cách nhau 2 giây, rồi dừng app (~9 giây).
// Mặc định của @nestjs/typeorm chờ ~30 giây; DB chung trên VPS luôn chạy sẵn nên chờ lâu chỉ chậm báo lỗi.
const RETRY_ATTEMPTS = 5;
const RETRY_DELAY_MS = 2000;

// Mỗi lần mở kết nối tối đa 5 giây. Thư viện pg mặc định chờ VÔ HẠN: sai host hoặc firewall chặn
// thì app treo, request đang chờ lấy kết nối cũng treo theo.
const CONNECT_TIMEOUT_MS = 5000;

// Chỉ dùng khi chạy NGOÀI NestJS (CLI của TypeORM, nếu sau này dùng migration), nơi autoLoadEntities không có tác dụng.
export interface TypeOrmParts {
  // Khai tường minh, không dùng glob '**/*.entity.js': webpack gộp code vào một file nên glob không tìm thấy gì.
  entities?: NonNullable<DataSourceOptions['entities']>;
  migrations?: NonNullable<DataSourceOptions['migrations']>;
}

// Nền chung, không có gì riêng của NestJS: dùng cho app (qua hàm bên dưới) và cho CLI TypeORM nếu cần.
export function buildTypeOrmOptions(
  databaseUrl: string,
  parts: TypeOrmParts = {},
): DataSourceOptions {
  return {
    type: 'postgres',
    url: databaseUrl,
    entities: parts.entities ?? [],
    migrations: parts.migrations ?? [],
    synchronize: false, //   ← KHÔNG tự sửa bảng theo code: DB dùng chung, entity cũ trên máy một người có thể xóa cột của cả nhóm
    migrationsRun: false, // ← nhóm đang sửa schema trực tiếp trên DB chung; có migration thì chạy tay, không chạy lúc app khởi động
    extra: { max: POOL_SIZE, connectionTimeoutMillis: CONNECT_TIMEOUT_MS }, // ← pool 5, mở kết nối ≤ 5s
  };
}

// Cấu hình cho app NestJS = nền chung + 2 thứ chỉ NestJS hiểu.
// Lưu ý (docs NestJS): entity chỉ được nhắc qua quan hệ (vd @OneToMany(() => Session)) mà không nằm
// trong forFeature nào thì KHÔNG tự nạp → cho nó vào forFeature của module dùng nó.
export function buildTypeOrmModuleOptions(
  databaseUrl: string,
): TypeOrmModuleOptions {
  return {
    ...buildTypeOrmOptions(databaseUrl),
    autoLoadEntities: true, //      ← bảng khai ở forFeature([User]) tự được đăng ký với kết nối
    retryAttempts: RETRY_ATTEMPTS, // ← DB chưa lên thì thử lại tối đa 5 lần
    retryDelay: RETRY_DELAY_MS, //    ← mỗi lần cách nhau 2 giây
  };
}
