import {
  BadRequestException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { IAuthUser } from '@org/guards/auth.model';
import * as bcrypt from 'bcrypt';
import type { Repository } from 'typeorm';
import type { Admin } from '../admins/entities/admin.entity';
import type {
  RotateRefreshTokenResult,
  SessionService,
} from '../session/session.service';
import type { TokenService } from '../session/token.service';
import type { User } from '../users/entities/user.entity';
import type { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import type { LoginAttemptsService } from './login-attempts.service';
import { LoginLockedError } from './types/auth.types';

// bcrypt giả: "hash" của mật khẩu X là chuỗi `hash:X`, để test chạy nhanh và biết chắc khi nào khớp.
jest.mock('bcrypt', () => ({
  hash: jest.fn(async () => 'dummy-hash'),
  compare: jest.fn(async (pw: string, hash: string) => hash === `hash:${pw}`),
}));

const PASSWORD = 'correct-password';
const activeUser = {
  id: 'us_1',
  status: 'ACTIVE',
  passwordHash: `hash:${PASSWORD}`,
} as User;

// Dựng một Admin giả với role `code` và đúng một quyền GET /admin/users/:id.
function adminWithRole(code: 'SUPER_ADMIN' | 'ADMIN'): Admin {
  return {
    id: 'ad_1',
    status: 'ACTIVE',
    passwordHash: `hash:${PASSWORD}`,
    role: {
      code,
      permissions: [
        {
          id: 1,
          module: 'Users',
          method: 'GET',
          path: '/admin/users/:id',
          name: 'Xem',
        },
      ],
    },
  } as Admin;
}

const foundSession = {
  token: { sid: 'ses_1', gen: 0, nonce: 'n', signature: 's' },
  owner: { type: 'user' as const, accountId: 'us_1', expiresAt: 99 },
};

// Dựng AuthService với các phụ thuộc là hàm giả (không cần DB, Redis).
// users, admins thay cho Repository<User>, Repository<Admin> của TypeORM: chỉ giả các hàm service gọi.
function createAuthServiceWithMocks() {
  const users = {
    findOne: jest.fn(async () => activeUser as User | null),
    findOneBy: jest.fn(async () => activeUser as User | null),
  };
  const admins = {
    findOne: jest.fn(async () => adminWithRole('ADMIN') as Admin | null),
    update: jest.fn(async () => ({ affected: 1 })),
  };
  const sessions = {
    createSession: jest.fn(async () => ({
      sid: 'ses_1',
      refreshToken: 'rt',
      expiresAt: 99,
    })),
    findSessionOwner: jest.fn(
      async () => foundSession as typeof foundSession | null,
    ),
    rotateRefreshToken: jest.fn(
      async (): Promise<RotateRefreshTokenResult> => ({
        status: 'ROTATED',
        refreshToken: 'rt2',
        expiresAt: 99,
      }),
    ),
    endSession: jest.fn(),
    endOtherSessions: jest.fn(async () => undefined),
  };
  const loginAttempts = {
    getLockRemainingMs: jest.fn(async () => 0),
    recordFailedLogin: jest.fn(async () => 0),
    recordSuccessfulLogin: jest.fn(async () => 0),
  };
  const tokens = { signAccessToken: jest.fn(async () => 'access') };
  const service = new AuthService(
    users as unknown as Repository<User>,
    admins as unknown as Repository<Admin>,
    sessions as unknown as SessionService,
    loginAttempts as unknown as LoginAttemptsService,
    tokens as unknown as TokenService,
    { createUser: jest.fn() } as unknown as UsersService,
  );
  return { service, users, admins, sessions, loginAttempts, tokens };
}

beforeEach(() => jest.mocked(bcrypt.compare).mockClear());

describe('AuthService.login', () => {
  it('đúng mật khẩu → tạo phiên, ký token, email được chuẩn hóa', async () => {
    const { service, users, sessions } = createAuthServiceWithMocks();
    await service.onModuleInit();
    const result = await service.login(
      'user',
      ' A@X.com ',
      PASSWORD,
      '1.1.1.1',
    );
    // Email tìm trong DB nằm trong tham số của điều kiện lower(email) = :email.
    expect(users.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          email: expect.objectContaining({
            objectLiteralParameters: { email: 'a@x.com' },
          }),
        },
      }),
    );
    expect(sessions.createSession).toHaveBeenCalledWith('user', 'us_1');
    expect(result).toEqual({
      accessToken: 'access',
      refreshToken: 'rt',
      refreshExpiresAt: 99,
    });
  });

  it.each([
    ['sai mật khẩu', () => 'wrong-password', () => activeUser],
    ['email không tồn tại', () => PASSWORD, () => null],
    [
      'tài khoản LOCKED',
      () => PASSWORD,
      () => ({ ...activeUser, status: 'LOCKED' }) as User,
    ],
    ['mật khẩu > 72 byte', () => 'x'.repeat(73), () => activeUser],
  ])(
    '%s → 401 INVALID_CREDENTIALS, bcrypt.compare đúng 1 lần',
    async (_name, password, foundUser) => {
      const { service, users, sessions, loginAttempts } =
        createAuthServiceWithMocks();
      await service.onModuleInit();
      users.findOne.mockResolvedValue(foundUser());
      await expect(
        service.login('user', 'a@x.com', password(), 'ip'),
      ).rejects.toThrow(new UnauthorizedException('INVALID_CREDENTIALS'));
      expect(bcrypt.compare).toHaveBeenCalledTimes(1);
      expect(loginAttempts.recordFailedLogin).toHaveBeenCalledTimes(1);
      expect(sessions.createSession).not.toHaveBeenCalled();
    },
  );

  it('đang bị khóa → LoginLockedError, không truy vấn DB', async () => {
    const { service, users, loginAttempts } = createAuthServiceWithMocks();
    loginAttempts.getLockRemainingMs.mockResolvedValue(5000);
    await expect(
      service.login('user', 'a@x.com', PASSWORD, 'ip'),
    ).rejects.toBeInstanceOf(LoginLockedError);
    expect(users.findOne).not.toHaveBeenCalled();
  });

  it('khóa xuất hiện đúng lúc đăng nhập đúng → LoginLockedError, không tạo phiên', async () => {
    const { service, sessions, loginAttempts } = createAuthServiceWithMocks();
    loginAttempts.recordSuccessfulLogin.mockResolvedValue(600000);
    await expect(
      service.login('user', 'a@x.com', PASSWORD, 'ip'),
    ).rejects.toBeInstanceOf(LoginLockedError);
    expect(sessions.createSession).not.toHaveBeenCalled();
  });

  it('Redis lỗi lúc đăng nhập → 503, không phải 500', async () => {
    const { service, loginAttempts } = createAuthServiceWithMocks();
    loginAttempts.getLockRemainingMs.mockRejectedValue(
      new Error('The client is closed'),
    );
    await expect(
      service.login('user', 'a@x.com', PASSWORD, 'ip'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('admin thường: token mang roles + perms {method, path}', async () => {
    const { service, tokens } = createAuthServiceWithMocks();
    await service.login('admin', 'a@x.com', PASSWORD, 'ip');
    expect(tokens.signAccessToken).toHaveBeenCalledWith({
      sub: 'ad_1',
      type: 'admin',
      sid: 'ses_1',
      roles: ['ADMIN'],
      perms: [{ method: 'GET', path: '/admin/users/:id' }],
    });
  });
});

describe('AuthService.refresh', () => {
  it('ROTATED → đọc DB đúng 1 lần, ký token mới', async () => {
    const { service, users, sessions } = createAuthServiceWithMocks();
    const result = await service.refresh('user', 'token');
    expect(users.findOneBy).toHaveBeenCalledTimes(1);
    expect(sessions.rotateRefreshToken).toHaveBeenCalledWith(
      foundSession.token,
      foundSession.owner,
      'OK',
    );
    expect(result.refreshToken).toBe('rt2');
  });

  it('tài khoản LOCKED → đổi token với DENY và trả 401', async () => {
    const { service, users, sessions } = createAuthServiceWithMocks();
    users.findOneBy.mockResolvedValue({
      ...activeUser,
      status: 'LOCKED',
    } as User);
    sessions.rotateRefreshToken.mockResolvedValue({ status: 'DENIED' });
    await expect(service.refresh('user', 'token')).rejects.toThrow(
      new UnauthorizedException('INVALID_REFRESH_TOKEN'),
    );
    expect(sessions.rotateRefreshToken).toHaveBeenCalledWith(
      foundSession.token,
      foundSession.owner,
      'DENY',
    );
  });

  it.each([
    ['REUSE', () => ({ status: 'REUSE' as const })],
    ['INVALID', () => ({ status: 'INVALID' as const })],
  ])('đổi token trả %s → 401', async (_name, reply) => {
    const { service, sessions } = createAuthServiceWithMocks();
    sessions.rotateRefreshToken.mockResolvedValue(reply());
    await expect(service.refresh('user', 'token')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('token của admin gửi vào endpoint fan → 401, không đọc DB', async () => {
    const { service, sessions, users } = createAuthServiceWithMocks();
    sessions.findSessionOwner.mockResolvedValue({
      ...foundSession,
      owner: { ...foundSession.owner, type: 'admin' as 'user' },
    });
    await expect(service.refresh('user', 'token')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(users.findOneBy).not.toHaveBeenCalled();
  });

  it('DB lỗi → 503', async () => {
    const { service, users } = createAuthServiceWithMocks();
    users.findOneBy.mockRejectedValue(new Error('connection refused'));
    await expect(service.refresh('user', 'token')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});

describe('AuthService.changeAdminPassword', () => {
  const caller = {
    id: 'ad_1',
    type: 'admin',
    sid: 'ses_keep',
    roles: ['ADMIN'],
    perms: [],
  } satisfies IAuthUser;

  it('đúng mật khẩu hiện tại → xóa phiên khác (giữ phiên đang gọi) rồi lưu hash mới', async () => {
    const { service, admins, sessions } = createAuthServiceWithMocks();
    await service.changeAdminPassword(caller, PASSWORD, 'new-password');
    expect(sessions.endOtherSessions).toHaveBeenCalledWith(
      'admin',
      'ad_1',
      'ses_keep',
    );
    expect(admins.update).toHaveBeenCalledWith(
      { id: 'ad_1' },
      { passwordHash: 'dummy-hash' },
    );
    expect(sessions.endSession).not.toHaveBeenCalled();
  });

  it.each([
    ['sai mật khẩu hiện tại', 'wrong-password', 'WRONG_CURRENT_PASSWORD'],
    [
      'mật khẩu hiện tại > 72 byte',
      `${PASSWORD}${'x'.repeat(72)}`,
      'WRONG_CURRENT_PASSWORD',
    ],
    ['mật khẩu mới trùng mật khẩu hiện tại', PASSWORD, 'SAME_PASSWORD'],
  ])('%s → 400 %s, không đổi gì', async (_name, current, code) => {
    const { service, admins, sessions } = createAuthServiceWithMocks();
    const next = code === 'SAME_PASSWORD' ? PASSWORD : 'new-password';
    await expect(
      service.changeAdminPassword(caller, current, next),
    ).rejects.toThrow(new BadRequestException(code));
    expect(sessions.endOtherSessions).not.toHaveBeenCalled();
    expect(admins.update).not.toHaveBeenCalled();
  });

  it('tài khoản đã bị khóa (access token còn hạn) → 401, không đổi gì', async () => {
    const { service, admins } = createAuthServiceWithMocks();
    admins.findOne.mockResolvedValue({
      ...adminWithRole('ADMIN'),
      status: 'LOCKED',
    } as Admin);
    await expect(
      service.changeAdminPassword(caller, PASSWORD, 'new-password'),
    ).rejects.toThrow(new UnauthorizedException('UNAUTHORIZED'));
    expect(admins.update).not.toHaveBeenCalled();
  });

  it('Redis lỗi lúc xóa phiên → 503, chưa lưu hash mới', async () => {
    const { service, admins, sessions } = createAuthServiceWithMocks();
    sessions.endOtherSessions.mockRejectedValue(
      new Error('The client is closed'),
    );
    await expect(
      service.changeAdminPassword(caller, PASSWORD, 'new-password'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(admins.update).not.toHaveBeenCalled();
  });
});
