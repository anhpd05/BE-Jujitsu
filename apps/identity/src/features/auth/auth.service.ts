import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
  type OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AccountType, IAuthUser } from '@org/guards/auth.model';
import * as bcrypt from 'bcrypt';
import { Raw, Repository } from 'typeorm';
import { BCRYPT_COST, BCRYPT_MAX_BYTES } from '../../common/constants';
import { normalizeEmail } from '../../common/utils';
import { Admin } from '../admins/entities/admin.entity';
import { SessionService } from '../session/session.service';
import { TokenService } from '../session/token.service';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import type { RegisterDto } from './dto/register.dto';
import { LoginAttemptsService } from './login-attempts.service';
import { LoginLockedError, type IIssuedTokens } from './types/auth.types';

// Tài khoản fan hoặc admin; `type` cho biết `row` là User hay Admin.
type Account = { type: 'user'; row: User } | { type: 'admin'; row: Admin };

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);
  // Hash giả để email không tồn tại vẫn tốn đúng 1 lần bcrypt: thời gian trả lời không tiết lộ email có hay không.
  private dummyPasswordHash!: string;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Admin) private readonly admins: Repository<Admin>,
    private readonly sessions: SessionService,
    private readonly loginAttempts: LoginAttemptsService,
    private readonly tokens: TokenService,
    private readonly userAccounts: UsersService,
  ) {}

  // Lúc khởi động: tạo sẵn hash giả dùng khi email không tồn tại.
  // NestJS tự gọi hàm tên onModuleInit lúc khởi động.
  async onModuleInit() {
    await this.createDummyPasswordHash();
  }

  // Tạo tài khoản fan: băm mật khẩu bằng bcrypt rồi lưu; trả id, email, full_name, phone (email trùng thì lỗi 409).
  async register(dto: RegisterDto) {
    const user = await this.userAccounts.createUser(dto);
    return {
      id: user.id,
      email: user.email,
      full_name: user.fullName,
      phone: user.phone,
    };
  }

  // Đăng nhập bằng email + mật khẩu cho fan hoặc admin; trả access/refresh token, lỗi DB/Redis đổi thành 503.
  login(
    type: AccountType,
    email: string,
    password: string,
    ip: string,
  ): Promise<IIssuedTokens> {
    return this.mapInfraErrorTo503(() =>
      this.loginWithPassword(type, email, password, ip),
    );
  }

  // Đổi refresh token cũ lấy cặp token mới cho fan hoặc admin; token không dùng được thì 401.
  // Q1: làm mới luôn đọc Postgres (không cache) để tài khoản vừa bị khóa không lấy được token mới.
  refresh(type: AccountType, refreshToken: string): Promise<IIssuedTokens> {
    return this.mapInfraErrorTo503(() =>
      this.refreshWithToken(type, refreshToken),
    );
  }

  // Kết thúc phiên (session) của người dùng đang đăng nhập.
  logout(user: IAuthUser): Promise<void> {
    return this.mapInfraErrorTo503(() =>
      this.sessions.endSession(user.type, user.id, user.sid),
    );
  }

  // Đổi mật khẩu của admin đang đăng nhập rồi xóa các phiên khác của tài khoản, giữ phiên `user.sid`.
  // Sai mật khẩu hiện tại → 400 WRONG_CURRENT_PASSWORD (không phải 401: FE sẽ tưởng hết phiên); trùng cũ → 400 SAME_PASSWORD.
  changeAdminPassword(
    user: IAuthUser,
    current: string,
    next: string,
  ): Promise<void> {
    return this.mapInfraErrorTo503(() =>
      this.replaceAdminPassword(user, current, next),
    );
  }

  // Băm một chuỗi ngẫu nhiên và lưu lại làm hash giả cho lần so mật khẩu của email không tồn tại.
  private async createDummyPasswordHash() {
    this.dummyPasswordHash = await bcrypt.hash(
      randomBytes(16).toString('hex'),
      BCRYPT_COST,
    );
  }

  // Chạy `work`; lỗi nghiệp vụ (401, 429...) giữ nguyên, lỗi DB/Redis đổi thành 503 để client biết thử lại sau.
  // Không trả 401 (tưởng bị đăng xuất) hay 500 (tưởng lỗi code). Log stack để tìm nguyên nhân; lỗi này không chứa mật khẩu/token.
  private async mapInfraErrorTo503<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      if (err instanceof HttpException || err instanceof LoginLockedError) {
        throw err;
      }
      this.logger.error(err instanceof Error ? err.stack : String(err));
      throw new ServiceUnavailableException('AUTH_UNAVAILABLE');
    }
  }

  // Các bước đăng nhập: kiểm khóa, so mật khẩu, đếm lần sai, tạo phiên; trả token hoặc ném 401/429.
  private async loginWithPassword(
    type: AccountType,
    rawEmail: string,
    password: string,
    ip: string,
  ): Promise<IIssuedTokens> {
    const email = normalizeEmail(rawEmail);
    // Bước 1: đang bị khóa thì từ chối luôn, không truy vấn DB, không tốn bcrypt.
    const lockMs = await this.loginAttempts.getLockRemainingMs(type, email, ip);
    if (lockMs > 0) throw new LoginLockedError(lockMs);

    // Bước 2: so mật khẩu. Luôn đúng 1 lần bcrypt.compare dù email sai hay mật khẩu quá dài.
    const account = await this.findAccountByEmail(type, email);
    const passwordTooLong = Buffer.byteLength(password) > BCRYPT_MAX_BYTES;
    const hashToCompare =
      account && !passwordTooLong
        ? account.row.passwordHash
        : this.dummyPasswordHash;
    const passwordMatches = await bcrypt.compare(password, hashToCompare);
    const canLogin =
      account !== null &&
      !passwordTooLong &&
      passwordMatches &&
      account.row.status === 'ACTIVE';

    // Bước 3: sai → đếm lần sai. Một mã chung cho sai email, sai mật khẩu, tài khoản bị khóa: không lộ lý do.
    if (!canLogin) {
      const lockedMs = await this.loginAttempts.recordFailedLogin(
        type,
        email,
        ip,
      );
      if (lockedMs > 0) throw new LoginLockedError(lockedMs);
      throw new UnauthorizedException('INVALID_CREDENTIALS');
    }
    // Khóa có thể vừa xuất hiện giữa bước 1 và lúc này (request song song sai mật khẩu).
    const lockedMs = await this.loginAttempts.recordSuccessfulLogin(
      type,
      email,
      ip,
    );
    if (lockedMs > 0) throw new LoginLockedError(lockedMs);

    // Bước 4: đúng → tạo phiên, cấp 2 token.
    const session = await this.sessions.createSession(type, account.row.id);
    return {
      accessToken: await this.createAccessToken(account, session.sid),
      refreshToken: session.refreshToken,
      refreshExpiresAt: session.expiresAt,
    };
  }

  // Các bước đổi mật khẩu: đọc hash từ DB, so mật khẩu hiện tại, băm mật khẩu mới, xóa phiên khác, lưu hash.
  private async replaceAdminPassword(
    user: IAuthUser,
    current: string,
    next: string,
  ): Promise<void> {
    const admin = await this.admins.findOne({
      where: { id: user.id },
      select: { id: true, status: true, passwordHash: true },
    });
    // Access token còn hạn nhưng tài khoản đã mất hoặc bị khóa: coi như hết phiên.
    if (!admin || admin.status !== 'ACTIVE') {
      throw new UnauthorizedException('UNAUTHORIZED');
    }
    // bcrypt chỉ so 72 byte đầu: mật khẩu dài hơn coi như sai, không để phần thừa bị bỏ qua.
    const currentMatches =
      Buffer.byteLength(current) <= BCRYPT_MAX_BYTES &&
      (await bcrypt.compare(current, admin.passwordHash));
    if (!currentMatches)
      throw new BadRequestException('WRONG_CURRENT_PASSWORD');
    if (next === current) throw new BadRequestException('SAME_PASSWORD');

    const passwordHash = await bcrypt.hash(next, BCRYPT_COST);
    // Xóa phiên trước, lưu hash sau: Redis hoặc DB lỗi giữa chừng thì tệ nhất là máy khác bị đăng xuất thừa,
    // không có lúc mật khẩu đã đổi mà phiên cũ vẫn sống.
    await this.sessions.endOtherSessions('admin', admin.id, user.sid);
    await this.admins.update({ id: admin.id }, { passwordHash });
  }

  // Các bước làm mới token: kiểm refresh token, đọc tài khoản từ DB, đổi token, ký access token mới; sai thì 401.
  private async refreshWithToken(
    type: AccountType,
    refreshToken: string,
  ): Promise<IIssuedTokens> {
    // Bước 1: tra phiên + kiểm chữ ký token; token fan gửi vào endpoint admin (hoặc ngược lại) bị từ chối.
    const session = await this.sessions.findSessionOwner(refreshToken);
    if (!session || session.owner.type !== type) {
      throw invalidRefreshTokenError();
    }

    // Bước 2: đọc tài khoản từ DB; bị khóa hoặc đã xóa thì phiên bị xóa luôn (DENY).
    const account = await this.findAccountById(type, session.owner.accountId);
    const mode = account?.row.status === 'ACTIVE' ? 'OK' : 'DENY';
    const rotation = await this.sessions.rotateRefreshToken(
      session.token,
      session.owner,
      mode,
    );
    // account null thì mode = DENY nên không thể ROTATED/GRACE; kiểm thêm để TypeScript biết account có giá trị.
    if (
      !account ||
      (rotation.status !== 'ROTATED' && rotation.status !== 'GRACE')
    ) {
      throw invalidRefreshTokenError();
    }

    // Bước 3: cấp access token mới với role/quyền vừa đọc từ DB.
    return {
      accessToken: await this.createAccessToken(account, session.token.sid),
      refreshToken: rotation.refreshToken,
      refreshExpiresAt: rotation.expiresAt,
    };
  }

  // Tìm fan hoặc admin theo email (admin kèm role + quyền); không thấy thì trả null.
  // passwordHash là cột select:false nên phải liệt kê `select` mới lấy được; chỉ lấy cột đăng nhập cần.
  private async findAccountByEmail(
    type: AccountType,
    email: string,
  ): Promise<Account | null> {
    if (type === 'user') {
      const row = await this.users.findOne({
        where: { email: lowerEmailEquals(email) },
        select: { id: true, status: true, passwordHash: true },
      });
      return row ? { type, row } : null;
    }
    const row = await this.admins.findOne({
      where: { email: lowerEmailEquals(email) },
      relations: { role: { permissions: true } },
      select: {
        id: true,
        status: true,
        passwordHash: true,
        role: { id: true, code: true, permissions: true },
      },
    });
    return row ? { type, row } : null;
  }

  // Tìm fan hoặc admin theo id (admin kèm role + quyền); không thấy thì trả null.
  private async findAccountById(
    type: AccountType,
    id: string,
  ): Promise<Account | null> {
    if (type === 'user') {
      const row = await this.users.findOneBy({ id });
      return row ? { type, row } : null;
    }
    const row = await this.admins.findOne({
      where: { id },
      relations: { role: { permissions: true } },
    });
    return row ? { type, row } : null;
  }

  // Ký access token: fan chỉ có id + sid, admin có thêm role và danh sách quyền.
  private createAccessToken(account: Account, sid: string): Promise<string> {
    if (account.type === 'user') {
      return this.tokens.signAccessToken({
        sub: account.row.id,
        type: 'user',
        sid,
      });
    }
    const { role } = account.row;
    return this.tokens.signAccessToken({
      sub: account.row.id,
      type: 'admin',
      sid,
      roles: [role.code],
      perms: role.permissions.map((p) => ({ method: p.method, path: p.path })),
    });
  }
}

// Tạo lỗi 401 INVALID_REFRESH_TOKEN dùng chung cho mọi trường hợp refresh token không dùng được.
function invalidRefreshTokenError() {
  return new UnauthorizedException('INVALID_REFRESH_TOKEN');
}

// Điều kiện where: lower("email") = email (email đã chuẩn hóa chữ thường trước khi gọi).
// So lower(email) để Postgres dùng được unique index uq_users_email_ci / uq_admins_email_ci (index tạo trên lower(email)).
function lowerEmailEquals(email: string) {
  return Raw((column) => `lower(${column}) = :email`, { email });
}
