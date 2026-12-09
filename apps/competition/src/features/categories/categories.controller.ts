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
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { CategoriesService } from './categories.service';
import { formatAgeGroup } from './category-order';
import { BulkCreateCategoriesDto } from './dto/bulk-create-categories.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import type { Category } from './entities/category.entity';
import type { ICategoryChanges } from './types/categories.types';

// Trang công khai của fan: hạng mục của giải đang hiện, không cần đăng nhập; giải ẩn thì 404.
@Controller('public/events')
export class PublicCategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  // Trả mọi hạng mục của giải đang hiện đã sắp xếp (không phân trang); giải ẩn hoặc không có thì 404.
  @Public()
  @Get(':eventId/categories')
  async listCategories(@Param('eventId', ParseDbIdPipe) eventId: number) {
    const items = await this.categories.listPublicCategories(eventId);
    return items.map(toCategoryResponse);
  }
}

// CMS của BTC quản lý hạng mục của giải. Quyền của từng route nằm trong danh mục @org/contracts/permissions.
@Controller('admin')
export class AdminCategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  // Trả mọi hạng mục của giải đã sắp: loại hình, giới tính, tuổi, hạng cân (không phân trang), kèm số hồ sơ đăng ký
  // total, approved (đã duyệt), pending (chờ duyệt) và progress (none/live/finished); giải không có thì 404.
  @AdminRoute('CATEGORIES_LIST')
  @Get('events/:eventId/categories')
  async listCategories(@Param('eventId', ParseDbIdPipe) eventId: number) {
    const items = await this.categories.listCategories(eventId);
    return items.map(({ category, counts, progress }) => ({
      ...toCategoryResponse(category),
      total: counts.total,
      approved: counts.approved,
      pending: counts.pending,
      progress,
    }));
  }

  // Tạo nhiều hạng mục một lần cho giải, trả { created, failed } (201); dòng lỗi nằm trong failed, không hủy cả lô.
  @AdminRoute('CATEGORIES_CREATE')
  @Post('events/:eventId/categories/bulk')
  async createCategories(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Body() dto: BulkCreateCategoriesDto,
  ) {
    const result = await this.categories.createCategories(eventId, dto);
    return {
      created: result.created,
      failed: result.failed.map((failure) => ({
        weight_class: failure.weightClass,
        name: failure.name,
        reason: failure.reason,
      })),
    };
  }

  // Trả chi tiết một hạng mục kèm tên loại hình và progress (none/live/finished); không có thì 404.
  @AdminRoute('CATEGORIES_DETAIL')
  @Get('categories/:id')
  async getCategory(@Param('id', ParseDbIdPipe) id: number) {
    const { category, progress } =
      await this.categories.getCategoryWithProgress(id);
    return { ...toCategoryResponse(category), progress };
  }

  // Sửa hạng mục (không gồm khóa danh sách), trả hạng mục sau khi sửa; body rỗng thì 400, không có thì 404, tên trùng thì 409.
  @AdminRoute('CATEGORIES_UPDATE')
  @Patch('categories/:id')
  async updateCategory(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: UpdateCategoryDto,
  ) {
    const changes: ICategoryChanges = {};
    if (dto.name !== undefined) changes.name = dto.name;
    if (dto.code !== undefined) changes.code = dto.code;
    if (dto.discipline_id !== undefined)
      changes.disciplineId = dto.discipline_id;
    if (dto.weight_class !== undefined) changes.weightClass = dto.weight_class;
    if (dto.gender !== undefined) changes.gender = dto.gender;
    if (dto.age_min !== undefined) changes.ageMin = dto.age_min;
    if (dto.age_max !== undefined) changes.ageMax = dto.age_max;
    if (dto.type !== undefined) changes.type = dto.type;
    if (dto.bracket_type !== undefined) changes.bracketType = dto.bracket_type;
    if (dto.max_participants !== undefined) {
      changes.maxParticipants = dto.max_participants;
    }
    return toCategoryResponse(
      await this.categories.updateCategory(id, changes),
    );
  }

  // Xóa mềm hạng mục, trả 204; không có thì 404, còn hồ sơ đăng ký thì 409 CATEGORY_IN_USE.
  @AdminRoute('CATEGORIES_DELETE')
  @Delete('categories/:id')
  @HttpCode(204)
  async deleteCategory(@Param('id', ParseDbIdPipe) id: number) {
    await this.categories.deleteCategory(id);
  }

  // Khóa danh sách hạng mục (ngừng nhận đăng ký), trả hạng mục; không có thì 404.
  @AdminRoute('CATEGORIES_LOCK')
  @Post('categories/:id/lock')
  @HttpCode(200)
  async lockCategory(@Param('id', ParseDbIdPipe) id: number) {
    return toCategoryResponse(await this.categories.setLocked(id, true));
  }

  // Mở khóa danh sách hạng mục, trả hạng mục; không có thì 404.
  @AdminRoute('CATEGORIES_UNLOCK')
  @Post('categories/:id/unlock')
  @HttpCode(200)
  async unlockCategory(@Param('id', ParseDbIdPipe) id: number) {
    return toCategoryResponse(await this.categories.setLocked(id, false));
  }
}

// Đổi hạng mục (đã nạp kèm loại hình) sang response (snake_case); age_group là nhãn nhóm tuổi để hiển thị.
function toCategoryResponse(category: Category) {
  return {
    id: category.id,
    event_id: category.eventId,
    name: category.name,
    code: category.code,
    discipline_id: category.disciplineId,
    discipline_name: category.discipline.name,
    weight_class: category.weightClass,
    gender: category.gender,
    age_min: category.ageMin,
    age_max: category.ageMax,
    age_group: formatAgeGroup(category.ageMin, category.ageMax),
    type: category.type,
    bracket_type: category.bracketType,
    max_participants: category.maxParticipants,
    is_locked: category.isLocked,
    // Trạng thái sơ đồ chữ thường (none/draft/published), đúng tên FE đọc.
    bracket: category.bracketState.toLowerCase(),
    created_at: category.createdAt,
    updated_at: category.updatedAt,
  };
}
