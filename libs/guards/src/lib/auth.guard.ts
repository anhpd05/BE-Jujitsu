// App dùng: providers: [{ provide: APP_GUARD, useClass: AccessTokenGuard }, { provide: AccessTokenVerifier, useExisting: <class kiểm JWT> }].
// Mọi route mặc định bị chặn; route phải khai @Public(), @UserRoute() hoặc @AdminRoute(...).
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  API_PREFIX,
  BEARER_TOKEN_PATTERN,
  SUPER_ADMIN,
  type IAccessTokenPayload,
  type IAuthUser,
} from './auth.model';

// Nhóm + tên quyền hiện trên CMS, ví dụ { module: 'users', name: 'Xem danh sách fan' }.
export interface IPermissionLabel {
  module: string;
  name: string;
}

// Route dành cho ai. Decorator ghi giá trị này lên route, guard và AdminRouteScanner đọc lại.
export type RouteAccess =
  | { kind: 'public' }
  | { kind: 'user' }
  | { kind: 'admin'; anyAdmin: true }
  | { kind: 'admin'; anyAdmin: false; permission: IPermissionLabel };

// Tên metadata mà decorator ghi và guard đọc
export const ROUTE_ACCESS_METADATA = 'routeAccess';

// Đánh dấu route công khai: không cần đăng nhập, guard cho qua luôn mà không kiểm token.
export const Public = () =>
  SetMetadata(ROUTE_ACCESS_METADATA, { kind: 'public' } satisfies RouteAccess);

// Đánh dấu route cho người dùng (fan) đã đăng nhập: chỉ cần token hợp lệ và type = 'user', không kiểm quyền.
export const UserRoute = () =>
  SetMetadata(ROUTE_ACCESS_METADATA, { kind: 'user' } satisfies RouteAccess);

// @AdminRoute({ module: ADMIN_MODULES.USERS, name: 'Xem danh sách fan' }): kiểm quyền theo method + path;
// AdminRouteScanner tìm ra route này; hiện chỉ identity ghi route của chính nó vào bảng permissions (PermissionSyncService).
// @AdminRoute('ANY_ADMIN'): mọi admin (logout, /admin/me).
export const AdminRoute = (access: 'ANY_ADMIN' | IPermissionLabel) => {
  const routeAccess: RouteAccess =
    access === 'ANY_ADMIN'
      ? { kind: 'admin', anyAdmin: true }
      : { kind: 'admin', anyAdmin: false, permission: access };
  return SetMetadata(ROUTE_ACCESS_METADATA, routeAccess);
};

// Tự khai kiểu request để lib không phụ thuộc express.
interface IAuthRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  route?: { path: string };
  user?: IAuthUser;
}

// Lấy người dùng guard đã gắn vào request: get(@CurrentUser() user: IAuthUser).
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<IAuthRequest>().user,
);

// Việc kiểm chữ ký JWT do app tự làm: identity kiểm bằng khóa của nó, service khác kiểm bằng khóa tải qua JWKS.
// App viết một class `implements AccessTokenVerifier` rồi đăng ký { provide: AccessTokenVerifier, useExisting: ClassĐó }.
export abstract class AccessTokenVerifier {
  // Kiểm chữ ký và hạn của access token, trả payload nếu hợp lệ; token sai thì ném lỗi (guard đổi thành 401).
  abstract verifyAccessToken(accessToken: string): Promise<IAccessTokenPayload>;
}

// '/api/admin/users/:id' → '/admin/users/:id', để quyền trong DB không phụ thuộc global prefix.
const API_PREFIX_PATTERN = new RegExp(`^/${API_PREFIX}(?=/|$)`);
// Bỏ tiền tố '/api' ở đầu path của route (path chỉ có '/api' thì trả '/'), các path khác giữ nguyên.
export function toPermissionPath(routePath: string): string {
  return routePath.replace(API_PREFIX_PATTERN, '') || '/';
}

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    // NestJS đưa vào class mà app đã đăng ký cho AccessTokenVerifier (identity: TokenService).
    private readonly accessTokenVerifier: AccessTokenVerifier,
  ) {}

  // NestJS gọi trước mỗi request: trả true thì cho vào, ném lỗi thì chặn.
  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Bước 1: route khai dành cho ai
    const access = this.reflector.getAllAndOverride<RouteAccess | undefined>(
      ROUTE_ACCESS_METADATA,
      [context.getHandler(), context.getClass()],
    );
    // quên khai @Public/@UserRoute/@AdminRoute thì chặn 403, không cho biết route có tồn tại hay không.
    if (!access) throw new ForbiddenException('ROUTE_ACCESS_NOT_DECLARED');
    if (access.kind === 'public') return true;

    // Bước 2: kiểm access token, gắn người dùng vào request
    const request = context.switchToHttp().getRequest<IAuthRequest>();
    const user = await this.verifyBearerToken(request.headers.authorization);

    // gán data sau khi token hợp lệ để controller hoặc service dùng: get(@CurrentUser() user: IAuthUser).
    request.user = user;

    // Bước 3: đúng loại tài khoản (fan không vào route admin và ngược lại)
    if (user.type !== access.kind) throw new ForbiddenException('FORBIDDEN');
    // Route user thì không cần kiểm quyền, chỉ cần token hợp lệ và đúng loại tài khoản.
    if (access.kind === 'user') return true;

    // Bước 4: route admin, so method + path của route với quyền trong token
    if (user.roles.includes(SUPER_ADMIN) || access.anyAdmin) return true;
    const routePath = toPermissionPath(request.route?.path ?? '');
    const hasPermission = user.perms.some(
      (p) => p.method === request.method && p.path === routePath,
    );
    if (!hasPermission) throw new ForbiddenException('PERMISSION_DENIED');
    return true;
  }

  // "Bearer eyJ..." → IAuthUser. Mọi lỗi đều trả cùng một 401, không cho client biết sai ở đâu.
  private async verifyBearerToken(
    authorizationHeader: string | string[] | undefined,
  ): Promise<IAuthUser> {
    const match =
      typeof authorizationHeader === 'string'
        ? BEARER_TOKEN_PATTERN.exec(authorizationHeader)
        : null;
    if (!match) throw new UnauthorizedException('UNAUTHORIZED');

    let payload: IAccessTokenPayload;
    try {
      payload = await this.accessTokenVerifier.verifyAccessToken(match[1]);
    } catch {
      throw new UnauthorizedException('UNAUTHORIZED');
    }
    return {
      id: payload.sub,
      type: payload.type,
      sid: payload.sid,
      roles: payload.roles ?? [],
      perms: payload.perms ?? [],
    };
  }
}
