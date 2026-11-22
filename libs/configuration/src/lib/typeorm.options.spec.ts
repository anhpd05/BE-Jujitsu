import { buildTypeOrmOptions } from './typeorm.options';

describe('buildTypeOrmOptions', () => {
  it('không tự đổi bảng, không tự chạy migration, pool 5 kết nối', () => {
    expect(
      buildTypeOrmOptions('postgresql://u:p@127.0.0.1:5432/identity_db'),
    ).toMatchObject({
      synchronize: false,
      migrationsRun: false,
      extra: { max: 5 },
    });
  });
});
