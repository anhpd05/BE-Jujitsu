import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
} from '@nestjs/common';
import { AdminRoute, CurrentUser, UserRoute } from '@org/guards/auth.guard';
import type { IAuthUser } from '@org/guards/auth.model';
import { AvatarService } from './avatar.service';
import { UpdateMeDto } from './dto/update-me.dto';
import { MeService } from './me.service';
import type { IUserProfileChanges } from './types/auth.types';

@Controller('me')
export class MeController {
  constructor(
    private readonly me: MeService,
    private readonly avatars: AvatarService,
  ) {}

  // Trả hồ sơ của fan đang đăng nhập.
  @UserRoute()
  @Get()
  getMyProfile(@CurrentUser() user: IAuthUser) {
    return this.me.getUserProfile(user.id);
  }

  // Trả chữ ký để app tải ảnh đại diện thẳng lên Cloudinary (200, không tạo gì ở BE); chưa cấu hình Cloudinary thì 503.
  // Tải xong, app gửi secure_url vào avatar_url của PATCH /me.
  @UserRoute()
  @Post('avatar/signature')
  @HttpCode(200)
  signAvatarUpload(@CurrentUser() user: IAuthUser) {
    return this.avatars.signUpload(user.id);
  }

  // Sửa full_name, phone, avatar_url của fan đang đăng nhập, trả hồ sơ mới; không gửi trường nào thì lỗi 400.
  @UserRoute()
  @Patch()
  updateMyProfile(@CurrentUser() user: IAuthUser, @Body() dto: UpdateMeDto) {
    const changes: IUserProfileChanges = {};
    if (dto.full_name !== undefined) changes.fullName = dto.full_name;
    if (dto.phone !== undefined) changes.phone = dto.phone;
    if (dto.avatar_url !== undefined) {
      if (dto.avatar_url !== null) {
        this.avatars.assertOwnUrl(user.id, dto.avatar_url);
      }
      changes.avatarUrl = dto.avatar_url;
    }
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    return this.me.updateUserProfile(user.id, changes);
  }

  // Fan tự xóa tài khoản của mình, không khôi phục được; thành công trả 204, đã xóa hoặc bị khóa thì 404.
  @UserRoute()
  @Delete()
  @HttpCode(204)
  deleteMyAccount(@CurrentUser() user: IAuthUser) {
    return this.me.deleteUserAccount(user.id);
  }
}

@Controller('admin/me')
export class AdminMeController {
  constructor(private readonly me: MeService) {}

  // Trả hồ sơ (kèm role và quyền) của admin đang đăng nhập.
  // AdminRoute('ANY_ADMIN') cho phép mọi admin (SUPER_ADMIN hoặc admin role khác) vào route này, để FE hiện thông tin profile của chính admin đang đăng nhập.
  @AdminRoute('ANY_ADMIN')
  @Get()
  getMyProfile(@CurrentUser() user: IAuthUser) {
    return this.me.getAdminProfile(user.id);
  }
}
