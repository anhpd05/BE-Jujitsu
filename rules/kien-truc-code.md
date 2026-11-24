# Kiến trúc code NestJS: tách lớp, abstract class, TypeORM Repository

Đọc trước khi viết module mới (entity, service, controller) hoặc hợp đồng dùng chung giữa app và lib.
Mục tiêu: code đọc là hiểu, không luộm thuộm, không mỗi người một kiểu. Đặt file ở thư mục nào: xem
[cau-truc-app.md](cau-truc-app.md).

## Tài liệu tham khảo

Dự án MMA của anhpd (`backend-nestjs`, máy anhpd: `G:\Other computers\My Laptop\D\Ki2Nam3\KienTrucVaThietKePhanMem\backend-nestjs`):

- `src/shared/base/`: `base.entity.ts`, `base.abstract.service.ts`.
- `src/features/permissions/`: module mẫu (service override + `super`).

Làm **theo cấu trúc** của MMA, **nhưng sửa 3 chỗ** ở mục "Khác MMA" bên dưới. Không chép nguyên.

## Luật

1. **Tách 2 lớp, mỗi lớp một việc. Không có lớp repository riêng.**
   - Controller: nhận HTTP, DTO, decorator quyền (`@Public`/`@UserRoute`/`@AdminRoute`), đổi tên trường cho response.
   - Service: nghiệp vụ (kiểm trùng, kiểm trạng thái, ghép dữ liệu) và gọi DB qua `Repository<Entity>` của TypeORM.
2. **Hợp đồng giữa các phần = `abstract class`**, không `interface` + chuỗi/Symbol + `@Inject('...')`.
   `interface` biến mất lúc chạy nên Nest không inject được; `abstract class` vừa là kiểu vừa là tên để inject.
3. **Không bọc `Repository<T>` của TypeORM:** không viết `*.repository.ts`, `BaseRepository`, `TypeOrmRepository`.
   `Repository<T>` đã là repository pattern: service không biết SQL, đổi Postgres sang MySQL chỉ là đổi cấu hình.
   Lớp bọc chỉ đổi tên hàm (`findOneBy` thành `findById`) và thêm một chỗ phải sửa. Service inject thẳng
   `@InjectRepository(Entity)` rồi gọi hàm có sẵn: `findOneBy`, `findOne({ where, relations })`, `find`, `save`,
   `create`, `update`, `softDelete`, `restore`, `upsert`, `exists` (`delete` chỉ cho bảng nối, xem luật 12).
4. **Không `any`, không ép kiểu để im lỗi.** Hàm có thể không tìm thấy thì trả `T | null` thật; không `as T`.
5. **Không hardcode:** thời hạn, giới hạn, tên khóa Redis, tên cookie ở `src/common/constants.ts` của app.
   Bí mật và giá trị theo môi trường ở biến môi trường.
6. **Đặt tên** theo mục "Đặt tên" trong `AGENTS.md`.
7. **Mỗi thư mục một việc** (`session/`, `login-attempts/`), không gom 2 việc vào một chỗ.
8. **Redis: gọi lệnh tường minh như MMA** (`hSet`, `hGetAll`, `hGet`, `zAdd`, `expire`; ghi nhiều khóa cùng lúc thì
   `multi()...exec()`). Script Lua chỉ viết khi nghiệp vụ phải đọc rồi ghi trong một bước, 2 request cùng lúc không được
   chen vào giữa: khóa, đếm có ngưỡng (vd. khóa đăng nhập sai, rate limit `INCR` + `EXPIRE` của MMA). Lua đặt trong file
   `*.script.ts`/`*.scripts.ts` riêng, đầu script ghi rõ `KEYS`, `ARGV`, giá trị trả về.
9. **Truy vấn hàm có sẵn không diễn đạt được** thì viết hàm `private` trong service, dùng find options. Ví dụ tìm
   user lúc đăng nhập ở `auth.service.ts`: `findOne` với ``where: { email: Raw(col => `lower(${col}) = :email`, { email }) }``
   để Postgres dùng index unique `lower(email)`, kèm `select` rõ ràng để lấy `passwordHash` (cột `select: false`).
10. **Entity không dùng `@Check`.** Cột chỉ nhận vài giá trị cố định của bảng mới viết
    `@Column({ type: 'enum', enum: ['A', 'B'] })` (dễ đọc, DB tự chặn giá trị lạ). Bảng đã có thì giữ `varchar`: đổi kiểu
    cột làm TypeORM xóa rồi thêm lại cột, mất dữ liệu; giá trị hợp lệ chặn ở code bằng kiểu union (vd.
    `AccountStatus = 'ACTIVE' | 'LOCKED'`, `PermissionMethod`).
11. **Test đơn vị** giả `Repository<Entity>` bằng object thường chứa `jest.fn()`, hoặc dùng `getRepositoryToken(Entity)`
    trong Nest testing module.
12. **Mọi entity Postgres kế thừa `TimestampedEntity`** (`@org/configuration/timestamped.entity`): 3 cột `created_at`,
    `updated_at`, `deleted_at` (như `timestamps` của Mongoose, thêm xóa mềm). Không khai lại 3 cột này.
    - Xóa dữ liệu nghiệp vụ bằng `softDelete()`, khôi phục bằng `restore()`; không dùng `delete()`.
    - `find`, `findOne`, `findOneBy` và QueryBuilder SELECT mặc định bỏ dòng đã xóa. Muốn thấy cả dòng đã xóa thì
      dùng `withDeleted: true` hoặc `.withDeleted()`.
    - `update()` không tự lọc: thêm `deletedAt: IsNull()` vào điều kiện để chỉ sửa dòng chưa xóa. `softDelete()` tự lọc.
    - Không dùng SQL thô (`repository.query`, `dataSource.query`) để đọc hoặc ghi dữ liệu nghiệp vụ của bảng có xóa mềm:
      SQL thô không tự lọc `deleted_at`.
    - Ngoại lệ: bảng nối ManyToMany (vd. `role_permissions`) không có 3 cột này. TypeORM không lọc xóa mềm khi nạp
      liên kết qua bảng nối; gỡ liên kết thì xóa hẳn dòng nối.
13. **Route admin khai quyền bằng code của danh mục** `@org/contracts/permissions` (`ALL_PERMISSIONS`):
    `@AdminRoute('USERS_LIST')`. Route mới: thêm một mục (code, `appService`, `module` = tên thư mục feature,
    `method`, `path` không có `/api`, `name`, `requires`) rồi gắn decorator. Lúc khởi động `AdminRouteScanner` kiểm
    method + path của route khớp danh mục, lệch thì app dừng; identity ghi cả danh mục vào bảng `permissions`.
    Không đổi tên code đã dùng. `@AdminRoute('ANY_ADMIN')` cho mọi admin, `@AdminRoute('SUPER_ADMIN')` cho route quản
    lý role, tài khoản admin.

## Khác MMA (3 chỗ phải sửa khi làm theo)

| MMA                                                                                                                             | Làm thế này                                                                                                                | Vì sao                                            |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `interface PermissionsRepositoryInterface` + `provide: 'PermissionsRepositoryInterface'` + `@Inject('...')` + `import * as ...` | Không có lớp repository; service khai `@InjectRepository(Permission) private readonly permissions: Repository<Permission>` | Không chuỗi, không `@Inject` riêng, không lớp bọc |
| `dto: T \| any`, `dto as any`, `order as any`, `findOne` trả `as T` dù có thể `null`                                            | Kiểu `DeepPartial<T>`, `Partial<T>`; `findOneBy` trả `T \| null`; service tự ném `NotFoundException`                       | TypeScript bắt được lỗi thật                      |
| `id: number` và `is_deleted` cố định trong base                                                                                 | Mỗi entity tự khai `id`; xóa mềm bằng `deleted_at` của `TimestampedEntity` (luật 12)                                       | Một cột cho biết đã xóa chưa và xóa lúc nào       |

## Mẫu

```ts
// matches.module.ts: đăng ký entity, export cho module khác
@Module({
  imports: [TypeOrmModule.forFeature([Match])],
  providers: [MatchesService],
  controllers: [MatchesController],
  exports: [TypeOrmModule],
})
export class MatchesModule {}

// matches.service.ts: nghiệp vụ + gọi thẳng Repository<Match>
@Injectable()
export class MatchesService {
  constructor(
    @InjectRepository(Match) private readonly matches: Repository<Match>,
  ) {}

  async getMatch(id: string) {
    const match = await this.matches.findOneBy({ id });
    if (!match) throw new NotFoundException('MATCH_NOT_FOUND');
    return match;
  }

  listByTournament(tournamentId: string) {
    return this.matches.find({ where: { tournamentId } });
  }

  async create(data: DeepPartial<Match>) {
    return this.matches.save(this.matches.create(data));
  }
}
```

Module khác (vd. `auth`) cần bảng này thì `imports: [MatchesModule]` rồi inject `Repository<Match>` như trên.

Hợp đồng app ↔ lib làm bằng `abstract class`, ví dụ `AccessTokenVerifier` (`libs/guards/src/lib/auth.guard.ts`): lib khai
`abstract class`, app `implements` rồi đăng ký `{ provide: AccessTokenVerifier, useExisting: TokenService }`.

## Ngoại lệ đã biết

`identity` (tháng 11/2026) còn dùng Lua cho tạo phiên, đổi refresh token, đăng xuất, khóa đăng nhập sai
(`features/session/session.scripts.ts`, `features/auth/login-attempts.script.ts`). Đang chạy đúng nên giữ nguyên, chưa đổi theo
luật 8. Nếu sau này sửa: tạo phiên và đăng xuất đổi sang lệnh thường được; đổi refresh token phải giữ Lua (hoặc WATCH
trên kết nối riêng), vì 2 tab làm mới cùng lúc cần đúng 1 `ROTATED` + 1 `GRACE` (test trong `session.service.spec.ts`).
