import { buildTypeOrmModuleOptions, buildTypeOrmOptions } from './typeorm.options';

const URL = 'postgresql://user:pass@127.0.0.1:5432/identity_db';

describe('buildTypeOrmOptions', () => {
  it('không tự đổi bảng lúc chạy, pool 5 kết nối, mở kết nối tối đa 5 giây', () => {
    expect(buildTypeOrmOptions(URL)).toMatchObject({
      type: 'postgres',
      url: URL,
      entities: [],
      migrations: [],
      synchronize: false,
      migrationsRun: false,
      extra: { max: 5, connectionTimeoutMillis: 5000 },
    });
  });

  it('dùng đúng danh sách entity và migration app truyền vào', () => {
    class User {}
    class Init1700000000000 {}
    expect(buildTypeOrmOptions(URL, { entities: [User], migrations: [Init1700000000000] })).toMatchObject({
      entities: [User],
      migrations: [Init1700000000000],
    });
  });
});

describe('buildTypeOrmModuleOptions', () => {
  it('tự nạp entity khai ở forFeature, thêm giới hạn thử lại kết nối, giữ nguyên phần còn lại', () => {
    expect(buildTypeOrmModuleOptions(URL)).toMatchObject({
      ...buildTypeOrmOptions(URL),
      autoLoadEntities: true,
      retryAttempts: 5,
      retryDelay: 2000,
    });
  });
});
