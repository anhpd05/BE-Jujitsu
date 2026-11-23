# Kiến trúc code NestJS: abstract, kế thừa, tách lớp

Đọc trước khi viết module mới (entity, repository, service, controller) hoặc hợp đồng dùng chung giữa app và lib.
Mục tiêu: code đọc là hiểu, không luộm thuộm, không mỗi người một kiểu.

## Tài liệu tham khảo

Dự án MMA của anhpd (`backend-nestjs`, máy anhpd: `G:\Other computers\My Laptop\D\Ki2Nam3\KienTrucVaThietKePhanMem\backend-nestjs`):

- `src/shared/base/`: `base.entity.ts`, `base.abstract.repository.ts`, `base.abstract.service.ts` và 2 interface.
- `src/features/permissions/`: module mẫu dùng các base trên (repository riêng, service override + `super`).

Làm **theo cấu trúc** của MMA, **nhưng sửa 3 chỗ** ở mục "Khác MMA" bên dưới. Không chép nguyên.

## Luật

1. **Tách 3 lớp, mỗi lớp một việc.**
   - Controller: nhận HTTP, DTO, decorator quyền (`@Public`/`@UserRoute`/`@AdminRoute`), đổi tên trường cho response.
   - Service: nghiệp vụ (kiểm trùng, kiểm trạng thái, ghép dữ liệu). Không viết query TypeORM trong service.
   - Repository: đọc/ghi DB. Không chứa nghiệp vụ.
2. **Hợp đồng giữa các phần = `abstract class`**, không `interface` + chuỗi/Symbol + `@Inject('...')`.
   `interface` biến mất lúc chạy nên Nest không inject được; `abstract class` vừa là kiểu vừa là tên để inject.
3. **Kế thừa để bỏ code lặp:** entity `extends BaseEntity`, repository `extends BaseRepository<T, TId>`,
   service thêm nghiệp vụ bằng override rồi gọi `super.xxx()`.
4. **Không `any`, không ép kiểu để im lỗi.** Hàm có thể không tìm thấy thì trả `T | null` thật; không `as T`.
   Ngoại lệ duy nhất: `as FindOptionsWhere<T>` trong base generic (TypeORM không suy được kiểu), có comment.
5. **Không hardcode:** thời hạn, giới hạn, tên khóa Redis, tên cookie ở `src/common/constants.ts` của app.
   Bí mật và giá trị theo môi trường ở biến môi trường.
6. **Đặt tên** theo mục "Đặt tên" trong `AGENTS.md`.
7. **Mỗi thư mục một việc** (`session/`, `login-attempts/`), không gom 2 việc vào một chỗ.
8. **Redis: gọi lệnh tường minh như MMA** (`hSet`, `hGetAll`, `hGet`, `zAdd`, `expire`; ghi nhiều khóa cùng lúc thì
   `multi()...exec()`). Script Lua chỉ viết khi nghiệp vụ phải đọc rồi ghi trong một bước, 2 request cùng lúc không được
   chen vào giữa: khóa, đếm có ngưỡng (vd. khóa đăng nhập sai, rate limit `INCR` + `EXPIRE` của MMA). Lua đặt trong file
   `*.script.ts`/`*.scripts.ts` riêng, đầu script ghi rõ `KEYS`, `ARGV`, giá trị trả về.

## Khác MMA (3 chỗ phải sửa khi làm theo)

| MMA                                                                                                                             | Làm thế này                                                                                                                                                                                     | Vì sao                                                      |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `interface PermissionsRepositoryInterface` + `provide: 'PermissionsRepositoryInterface'` + `@Inject('...')` + `import * as ...` | `abstract class PermissionsRepository`; service khai `private readonly permissions: PermissionsRepository`; module `{ provide: PermissionsRepository, useClass: TypeOrmPermissionsRepository }` | Không chuỗi, không `@Inject`, gõ sai tên thì TypeScript báo |
| `dto: T \| any`, `dto as any`, `order as any`, `findOne` trả `as T` dù có thể `null`                                            | Kiểu `DeepPartial<T>`, `Partial<T>`; `findById` trả `T \| null`; service tự ném `NotFoundException`                                                                                             | TypeScript bắt được lỗi thật                                |
| `id: number` và `is_deleted` cố định trong base                                                                                 | `BaseRepository<T, TId>`: kiểu id là tham số; xóa mềm chỉ ở base riêng cho bảng có xóa mềm                                                                                                      | Bảng identity dùng id chuỗi `us_...`, không xóa mềm         |

## Mẫu

```ts
// Hợp đồng (dùng làm tên inject luôn)
export abstract class BaseRepository<T, TId> {
  abstract findById(id: TId): Promise<T | null>;
  abstract create(data: DeepPartial<T>): Promise<T>;
  abstract update(id: TId, changes: Partial<T>): Promise<void>;
}

// Cài bằng TypeORM, dùng chung cho mọi bảng
export abstract class TypeOrmRepository<
  T extends { id: TId },
  TId,
> extends BaseRepository<T, TId> {
  protected constructor(protected readonly repo: Repository<T>) {
    super();
  }
  findById(id: TId) {
    // TypeORM không suy được kiểu `where` với T generic
    return this.repo.findOneBy({ id } as FindOptionsWhere<T>);
  }
  // create, update tương tự
}

// Repository của 1 bảng: chỉ thêm truy vấn riêng
@Injectable()
export class MatchesRepository extends TypeOrmRepository<Match, string> {
  constructor(@InjectRepository(Match) repo: Repository<Match>) {
    super(repo);
  }
  findByTournament(tournamentId: string) {
    /* query builder */
  }
}

// Service: nghiệp vụ, override + super
@Injectable()
export class MatchesService {
  constructor(private readonly matches: MatchesRepository) {}
  async getMatch(id: string) {
    const match = await this.matches.findById(id);
    if (!match) throw new NotFoundException('MATCH_NOT_FOUND');
    return match;
  }
}
```

Hợp đồng app ↔ lib làm cùng kiểu, ví dụ `AccessTokenVerifier` (`libs/guards/src/lib/auth.guard.ts`): lib khai
`abstract class`, app `implements` rồi đăng ký `{ provide: AccessTokenVerifier, useExisting: TokenService }`.

## Ngoại lệ đã biết

`identity` (Phase 4–7, tháng 11/2026) chưa có lớp repository riêng: `UsersService`, `AdminsService` đóng vai repository
(chỉ query, không nghiệp vụ), nghiệp vụ nằm ở `AuthService`, `MeService`. Chấp nhận vì identity không có CRUD chung.
Thêm bảng hoặc CRUD mới cho identity thì làm theo luật trên.

Repository chỉ có 1–2 lệnh đặc thù, không có CRUD chung (ví dụ `PermissionsRepository.upsertPermissions` của identity):
viết class `@Injectable` thường, inject thẳng class đó, chưa cần `abstract class` + `BaseRepository`. Khi repository
bắt đầu có CRUD (tạo, sửa, xóa, tìm, phân trang) thì chuyển sang mẫu ở trên.

`identity` (tháng 11/2026) còn dùng Lua cho tạo phiên, đổi refresh token, đăng xuất, khóa đăng nhập sai
(`session/session.scripts.ts`, `login-attempts/login-attempts.script.ts`). Đang chạy đúng nên giữ nguyên, chưa đổi theo
luật 8. Nếu sau này sửa: tạo phiên và đăng xuất đổi sang lệnh thường được; đổi refresh token phải giữ Lua (hoặc WATCH
trên kết nối riêng), vì 2 tab làm mới cùng lúc cần đúng 1 `ROTATED` + 1 `GRACE` (test trong `session.service.spec.ts`).
