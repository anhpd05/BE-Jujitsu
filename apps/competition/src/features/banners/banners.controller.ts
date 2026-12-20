import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { AdminRoute, Public } from '@org/guards/auth.guard';
import { ParseObjectIdPipe } from '../../common/object-id.pipe';
import { parseIsoDate } from '../../common/utils';
import { BannersService } from './banners.service';
import { CreateBannerDto } from './dto/create-banner.dto';
import { UpdateBannerDto } from './dto/update-banner.dto';
import type { BannerRecord } from './schemas/banner.schema';
import type { IBannerChanges } from './types/banners.types';

// CMS: banner trang chủ. Quyền của từng route nằm trong danh mục @org/contracts/permissions.
@Controller('admin/banners')
export class AdminBannersController {
  constructor(private readonly banners: BannersService) {}

  // Trả mọi banner (cả banner tắt, hết hạn) theo thứ tự hiển thị, không phân trang.
  @AdminRoute('BANNERS_LIST')
  @Get()
  async listBanners() {
    return (await this.banners.listBanners()).map(toAdminBannerResponse);
  }

  // Thêm banner (201); ends_at không sau starts_at thì 400 BANNER_INVALID_PERIOD.
  @AdminRoute('BANNERS_CREATE')
  @Post()
  async createBanner(@Body() dto: CreateBannerDto) {
    return toAdminBannerResponse(
      await this.banners.createBanner({
        title: dto.title,
        imageUrl: dto.image_url,
        linkUrl: dto.link_url,
        isActive: dto.is_active,
        startsAt: parseIsoDate(dto.starts_at),
        endsAt: parseIsoDate(dto.ends_at),
        position: dto.position,
      }),
    );
  }

  // Sửa banner (gồm is_active, position), trả banner sau khi sửa; body rỗng thì 400, không có thì 404.
  @AdminRoute('BANNERS_UPDATE')
  @Patch(':id')
  async updateBanner(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateBannerDto,
  ) {
    const changes: IBannerChanges = {};
    if (dto.title !== undefined) changes.title = dto.title;
    if (dto.image_url !== undefined) changes.imageUrl = dto.image_url;
    if (dto.link_url !== undefined) changes.linkUrl = dto.link_url;
    if (dto.is_active !== undefined) changes.isActive = dto.is_active;
    if (dto.starts_at !== undefined) {
      changes.startsAt = parseIsoDate(dto.starts_at);
    }
    if (dto.ends_at !== undefined) changes.endsAt = parseIsoDate(dto.ends_at);
    if (dto.position !== undefined) changes.position = dto.position;
    return toAdminBannerResponse(await this.banners.updateBanner(id, changes));
  }

  // Xóa mềm banner, trả 204; không có thì 404 BANNER_NOT_FOUND.
  @AdminRoute('BANNERS_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteBanner(@Param('id', ParseObjectIdPipe) id: string) {
    await this.banners.deleteBanner(id);
  }
}

// App/web: banner đang hiện trên trang chủ.
@Controller('public/banners')
export class PublicBannersController {
  constructor(private readonly banners: BannersService) {}

  // Trả banner đang bật và trong thời gian hiện, theo thứ tự hiển thị. Không cache: tắt trên CMS là mất ngay.
  @Public()
  @Get()
  async listActiveBanners() {
    return (await this.banners.listActiveBanners()).map(toPublicBannerResponse);
  }
}

// Banner cho fan: chỉ các trường cần để hiện và mở link.
export function toPublicBannerResponse(banner: BannerRecord) {
  return {
    id: banner._id.toString(),
    title: banner.title,
    image_url: banner.imageUrl,
    link_url: banner.linkUrl,
    display_order: banner.displayOrder,
  };
}

// Banner cho CMS (snake_case), thêm trạng thái bật/tắt, thời gian hiện và mốc giờ.
function toAdminBannerResponse(banner: BannerRecord) {
  return {
    ...toPublicBannerResponse(banner),
    is_active: banner.isActive,
    starts_at: banner.startsAt,
    ends_at: banner.endsAt,
    created_at: banner.createdAt,
    updated_at: banner.updatedAt,
  };
}
