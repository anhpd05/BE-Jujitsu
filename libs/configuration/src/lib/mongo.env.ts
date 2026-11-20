// PHIẾU KIỂM "mongo": service dùng MongoDB chọn phiếu này ở bước ① (env.validation.ts).
//   Dùng cho: scoring (scoring_db), competition (competition_content_db).
//   Dạng chuỗi dev và Docker khác nhau, xem rules/ha-tang-docker.md.
//   → kết quả { MONGO_URL }, sau đó app.module.ts lấy ra đưa cho MongooseModule.forRootAsync
import { type EnvSlice, readUrl } from './validate-env';

export interface MongoEnv {
  MONGO_URL: string;
}

export const mongoEnv: EnvSlice<MongoEnv> = (raw, errors) => ({
  MONGO_URL: readUrl(
    raw,
    'MONGO_URL',
    ['mongodb://', 'mongodb+srv://'],
    errors,
  ),
});
