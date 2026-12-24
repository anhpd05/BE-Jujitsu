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
} from '../../common/constants';
import { ApiResponse } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { RegisterDto } from './dto/register.dto';
import { LoginLockedError, type IIssuedTokens } from './types/auth.types';

// App fan: refresh token trả trong body, app tự cất.
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // Đăng ký tài khoản fan mới, trả id, email, full_name, phone; email đã có thì lỗi 409.
  @ApiResponse({
    status: 409,
    description: 'EMAIL_EXISTS: email đã có tài khoản',
  })
  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  // Đăng nhập fan: trả access token và refresh token trong body; sai thông tin thì 401, bị khóa thì 429.
  @ApiResponse({
    status: 401,
    description: 'INVALID_CREDENTIALS: sai email hoặc mật khẩu',
  })
  @ApiResponse({
    status: 429,
    description: 'LOGIN_LOCKED: sai nhiều lần, chờ theo header Retry-After',
  })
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

  // Đổi refresh token fan lấy cặp token mới (trong body); token sai, hết hạn hoặc tài khoản bị khóa thì 401.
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

  // Đăng xuất fan: kết thúc phiên (session) hiện tại, trả 204 không có body.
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

  // Đăng nhập admin: access token trong body, refresh token đặt vào cookie HttpOnly; lỗi 401/429 giống app fan.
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

  // Đổi refresh token trong cookie lấy token mới; thiếu cookie hoặc token sai thì 401 và xóa cookie.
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

  // Đăng xuất admin: kết thúc phiên hiện tại và xóa cookie refresh token, trả 204.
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

  // Admin đang đăng nhập đổi mật khẩu của mình, trả 204; sai mật khẩu hiện tại hoặc mật khẩu mới trùng cũ thì 400.
  // Phiên đang dùng giữ nguyên (cookie, access token không đổi), các phiên khác của tài khoản bị xóa.
  @AdminRoute('ANY_ADMIN')
  @Post('change-password')
  @HttpCode(204)
  async changePassword(
    @CurrentUser() user: IAuthUser,
    @Body() dto: ChangePasswordDto,
  ) {
    await this.auth.changeAdminPassword(user, dto.current, dto.next);
  }
}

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

// Ghi refresh token vào cookie HttpOnly của response; cookie sống đúng bằng thời gian của phiên.
function setAdminRefreshCookie(res: Response, tokens: IIssuedTokens) {
  res.cookie(ADMIN_REFRESH_COOKIE, tokens.refreshToken, {
    ...ADMIN_REFRESH_COOKIE_OPTIONS,
    maxAge: tokens.refreshExpiresAt - Date.now(), // cookie hết hạn cùng lúc với phiên
  });
}

// Xóa cookie refresh token của admin trên trình duyệt.
function clearAdminRefreshCookie(res: Response) {
  res.clearCookie(ADMIN_REFRESH_COOKIE, ADMIN_REFRESH_COOKIE_OPTIONS);
}
