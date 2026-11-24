import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AccessTokenGuard,
  AdminRoute,
  Public,
  UserRoute,
  toPermissionPath,
  type AccessTokenVerifier,
} from './auth.guard';
import type { IAccessTokenPayload, IAuthUser } from './auth.model';

// Controller giả: thân hàm không quan trọng, chỉ cần decorator gắn metadata.
class FakeController {
  // Route công khai: gắn @Public().
  @Public() health() {
    return 'ok';
  }
  // Route không khai decorator nào: guard phải chặn.
  noDecorator() {
    return 'ok';
  }
  // Route cho người dùng: gắn @UserRoute().
  @UserRoute() me() {
    return 'ok';
  }
  // Route admin cần quyền GET /admin/users/:id: gắn @AdminRoute với code USERS_DETAIL của danh mục.
  @AdminRoute('USERS_DETAIL') getUser() {
    return 'ok';
  }
  // Route chỉ SUPER_ADMIN: gắn @AdminRoute('SUPER_ADMIN').
  @AdminRoute('SUPER_ADMIN') superAdminOnly() {
    return 'ok';
  }
  // Route cho mọi admin: gắn @AdminRoute('ANY_ADMIN').
  @AdminRoute('ANY_ADMIN') adminLogout() {
    return 'ok';
  }
}

const tokenBase = {
  iss: 'identity',
  aud: 'vijj-api',
  iat: 0,
  exp: 0,
  sid: 'ses_1',
};
const fan: IAccessTokenPayload = { ...tokenBase, sub: 'us_1', type: 'user' };
const staff: IAccessTokenPayload = {
  ...tokenBase,
  sub: 'ad_2',
  type: 'admin',
  roles: ['STAFF'],
  perms: [{ method: 'GET', path: '/admin/users/:id' }],
};
const superAdmin: IAccessTokenPayload = {
  ...tokenBase,
  sub: 'ad_1',
  type: 'admin',
  roles: ['SUPER_ADMIN'],
};

interface IFakeRequest {
  method: string;
  headers: Record<string, string>;
  route?: { path: string };
  user?: IAuthUser;
}

// Tạo guard với bộ kiểm token giả: chỉ token 'good' hợp lệ và trả về `payload`.
function createGuard(payload?: IAccessTokenPayload) {
  const verifyAccessToken = jest.fn(async (accessToken: string) => {
    if (!payload || accessToken !== 'good') throw new Error('bad token');
    return payload;
  });
  const fakeVerifier: AccessTokenVerifier = { verifyAccessToken };
  const guard = new AccessTokenGuard(new Reflector(), fakeVerifier);

  // Giả lập một request đi vào hàm `handler` của FakeController.
  const callGuard = (
    handler: keyof FakeController,
    requestOverrides: Partial<IFakeRequest> = {},
  ) => {
    const request: IFakeRequest = {
      method: 'GET',
      headers: { authorization: 'Bearer good' },
      ...requestOverrides,
    };
    const context = {
      getHandler: () => FakeController.prototype[handler],
      getClass: () => FakeController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { result: guard.canActivate(context), request };
  };
  return { callGuard, verifyAccessToken };
}

const adminUsersRoute = { path: '/api/admin/users/:id' };

describe('AccessTokenGuard', () => {
  it('@Public cho qua mà không kiểm token', async () => {
    const { callGuard, verifyAccessToken } = createGuard();
    await expect(callGuard('health', { headers: {} }).result).resolves.toBe(
      true,
    );
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it('route không khai decorator → 403 ROUTE_ACCESS_NOT_DECLARED', async () => {
    const { callGuard } = createGuard(fan);
    await expect(callGuard('noDecorator').result).rejects.toThrow(
      new ForbiddenException('ROUTE_ACCESS_NOT_DECLARED'),
    );
  });

  it.each([
    ['thiếu header', {}],
    ['sai scheme', { authorization: 'Basic abc' }],
    ['token sai', { authorization: 'Bearer bad' }],
  ])('%s → 401', async (_name, headers) => {
    const { callGuard } = createGuard(fan);
    await expect(callGuard('me', { headers }).result).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('user gọi route user → qua, req.user có roles/perms mặc định []', async () => {
    const { callGuard } = createGuard(fan);
    const { result, request } = callGuard('me');
    await expect(result).resolves.toBe(true);
    expect(request.user).toEqual({
      id: 'us_1',
      type: 'user',
      sid: 'ses_1',
      roles: [],
      perms: [],
    });
  });

  it('user gọi route admin → 403', async () => {
    const { callGuard } = createGuard(fan);
    await expect(
      callGuard('getUser', { route: adminUsersRoute }).result,
    ).rejects.toThrow(new ForbiddenException('FORBIDDEN'));
  });

  it('admin gọi route user → 403', async () => {
    const { callGuard } = createGuard(staff);
    await expect(callGuard('me').result).rejects.toThrow(
      new ForbiddenException('FORBIDDEN'),
    );
  });

  it('SUPER_ADMIN không có perms vẫn qua', async () => {
    const { callGuard } = createGuard(superAdmin);
    await expect(
      callGuard('getUser', { method: 'DELETE', route: adminUsersRoute }).result,
    ).resolves.toBe(true);
  });

  it("@AdminRoute('ANY_ADMIN') cho mọi admin", async () => {
    const { callGuard } = createGuard({ ...staff, perms: [] });
    await expect(
      callGuard('adminLogout', {
        method: 'POST',
        route: { path: '/api/admin/auth/logout' },
      }).result,
    ).resolves.toBe(true);
  });

  it("@AdminRoute('SUPER_ADMIN'): admin thường có đủ perms vẫn 403 PERMISSION_DENIED", async () => {
    const { callGuard } = createGuard({
      ...staff,
      perms: [{ method: 'POST', path: '/admin/roles' }],
    });
    await expect(
      callGuard('superAdminOnly', {
        method: 'POST',
        route: { path: '/api/admin/roles' },
      }).result,
    ).rejects.toThrow(new ForbiddenException('PERMISSION_DENIED'));
  });

  it("@AdminRoute('SUPER_ADMIN'): SUPER_ADMIN qua", async () => {
    const { callGuard } = createGuard(superAdmin);
    await expect(
      callGuard('superAdminOnly', {
        method: 'POST',
        route: { path: '/api/admin/roles' },
      }).result,
    ).resolves.toBe(true);
  });

  it('method + path khớp quyền → qua', async () => {
    const { callGuard } = createGuard(staff);
    await expect(
      callGuard('getUser', { route: adminUsersRoute }).result,
    ).resolves.toBe(true);
  });

  it('cùng path nhưng khác method → 403 PERMISSION_DENIED', async () => {
    const { callGuard } = createGuard(staff);
    await expect(
      callGuard('getUser', { method: 'DELETE', route: adminUsersRoute }).result,
    ).rejects.toThrow(new ForbiddenException('PERMISSION_DENIED'));
  });

  it('admin không có quyền nào → 403 PERMISSION_DENIED', async () => {
    const { callGuard } = createGuard({ ...staff, perms: undefined });
    await expect(
      callGuard('getUser', { route: adminUsersRoute }).result,
    ).rejects.toThrow(new ForbiddenException('PERMISSION_DENIED'));
  });
});

describe('toPermissionPath', () => {
  it.each([
    ['/api/admin/users/:id', '/admin/users/:id'],
    ['/api', '/'],
    ['/apiary/x', '/apiary/x'],
  ])('%s → %s', (input, expected) => {
    expect(toPermissionPath(input)).toBe(expected);
  });
});
