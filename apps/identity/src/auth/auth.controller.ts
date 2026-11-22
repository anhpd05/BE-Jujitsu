import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpException,
  HttpStatus,
  Ip,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AdminRoute,
  CurrentUser,
  Public,
  UserRoute,
} from '@org/guards/auth.guard';
import type { IAuthUser } from '@org/guards/auth.model';
import type { Request, Response } from 'express';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  ADMIN_REFRESH_COOKIE,
  ADMIN_REFRESH_COOKIE_OPTIONS,
} from '../common/constants';
import { LoginDto, RefreshDto, RegisterDto } from './auth.dto';
import {
  AuthService,
  LoginLockedError,
  type IIssuedTokens,
} from './auth.service';

// Phần body chung của login/refresh (fan và admin).
function toAccessTokenResponse(tokens: IIssuedTokens) {
  return {
    access_token: tokens.accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
  };
}

// Chạy đăng nhập; bị khóa vì sai nhiều lần thì trả 429 kèm Retry-After (số giây phải chờ).
async function loginOrRespond429(
  res: Response,
  login: () => Promise<IIssuedTokens>,
): Promise<IIssuedTokens> {
  try {
    return await login();
  } catch (err) {
    if (!(err instanceof LoginLockedError)) throw err;
    res.setHeader('Retry-After', String(Math.ceil(err.retryAfterMs / 1000)));
    throw new HttpException('LOGIN_LOCKED', HttpStatus.TOO_MANY_REQUESTS);
  }
}

function setAdminRefreshCookie(res: Response, tokens: IIssuedTokens) {
  res.cookie(ADMIN_REFRESH_COOKIE, tokens.refreshToken, {
    ...ADMIN_REFRESH_COOKIE_OPTIONS,
    maxAge: tokens.refreshExpiresAt - Date.now(), // cookie hết hạn cùng lúc với phiên
  });
}

function clearAdminRefreshCookie(res: Response) {
  res.clearCookie(ADMIN_REFRESH_COOKIE, ADMIN_REFRESH_COOKIE_OPTIONS);
}

// App fan: refresh token trả trong body, app tự cất.
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async login(
    @Body() dto: LoginDto,
    @Ip() ip: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await loginOrRespond429(res, () =>
      this.auth.login('user', dto.email, dto.password, ip ?? 'unknown'),
    );
    return {
      ...toAccessTokenResponse(tokens),
      refresh_token: tokens.refreshToken,
      refresh_expires_at: tokens.refreshExpiresAt,
    };
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async refresh(@Body() dto: RefreshDto) {
    const tokens = await this.auth.refresh('user', dto.refresh_token);
    return {
      ...toAccessTokenResponse(tokens),
      refresh_token: tokens.refreshToken,
      refresh_expires_at: tokens.refreshExpiresAt,
    };
  }

  @UserRoute()
  @Post('logout')
  @HttpCode(204)
  async logout(@CurrentUser() user: IAuthUser) {
    await this.auth.logout(user);
  }
}

// Admin CMS: refresh token trong cookie, body không có refresh_token.
@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async login(
    @Body() dto: LoginDto,
    @Ip() ip: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await loginOrRespond429(res, () =>
      this.auth.login('admin', dto.email, dto.password, ip ?? 'unknown'),
    );
    setAdminRefreshCookie(res, tokens);
    return toAccessTokenResponse(tokens);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies: Record<string, unknown> = req.cookies ?? {};
    const refreshToken = cookies[ADMIN_REFRESH_COOKIE];
    try {
      if (typeof refreshToken !== 'string') {
        throw new UnauthorizedException('INVALID_REFRESH_TOKEN');
      }
      const tokens = await this.auth.refresh('admin', refreshToken);
      setAdminRefreshCookie(res, tokens);
      return toAccessTokenResponse(tokens);
    } catch (err) {
      // Token hỏng thì xóa cookie luôn để trình duyệt không gửi lại mãi.
      if (err instanceof UnauthorizedException) clearAdminRefreshCookie(res);
      throw err;
    }
  }

  @AdminRoute('ANY_ADMIN')
  @Post('logout')
  @HttpCode(204)
  async logout(
    @CurrentUser() user: IAuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.logout(user);
    clearAdminRefreshCookie(res);
  }
}
