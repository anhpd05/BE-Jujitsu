// Tạo mỗi service một user, chỉ có quyền readWrite trên database của chính nó.
// Docker tự chạy file này MỘT LẦN khi volume còn trống.
// Trên máy đã có dữ liệu: chạy tay bằng mongosh --file (user đã có thì bỏ qua, không lỗi).
// Mật khẩu đọc từ biến môi trường của container (gốc ở .env).

const services = [
  { db: 'scoring_db', user: 'scoring_user', pwdEnv: 'SCORING_DB_PASSWORD' },
  { db: 'competition_content_db', user: 'competition_content_user', pwdEnv: 'COMPETITION_CONTENT_DB_PASSWORD' },
  // Dự phòng: thiết kế hiện tại (Docs/kien-truc/07) commerce chưa dùng Mongo.
  { db: 'commerce_content_db', user: 'commerce_content_user', pwdEnv: 'COMMERCE_CONTENT_DB_PASSWORD' },
];

for (const s of services) {
  const pwd = process.env[s.pwdEnv];
  if (!pwd) throw new Error(`Thiếu biến môi trường ${s.pwdEnv}`);

  const target = db.getSiblingDB(s.db);
  if (target.getUser(s.user)) {
    print(`Bỏ qua ${s.user}: đã tồn tại`);
    continue;
  }
  target.createUser({ user: s.user, pwd, roles: [{ role: 'readWrite', db: s.db }] });
  print(`Đã tạo ${s.user} trên ${s.db}`);
}
