import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AdminRoute, Public } from '@org/guards/auth.guard';
import { LIST_DEFAULT_PAGE_SIZE } from '../../common/constants';
import { ParseDbIdPipe } from '../../common/db-id.pipe';
import { parseIsoDate } from '../../common/utils';
import { CreateEventDto } from './dto/create-event.dto';
import { ListEventsQueryDto } from './dto/list-events-query.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { EventsService } from './events.service';
import type {
  IEventChanges,
  IEventWithCategoryCount,
} from './types/events.types';

// Trang công khai của fan: chỉ giải đang hiện (is_public = true), không cần đăng nhập, không lộ giải ẩn.
@Controller('public/events')
export class PublicEventsController {
  constructor(private readonly events: EventsService) {}

  // Trả mọi giải đang hiện, bắt đầu muộn nhất trước (không phân trang), kèm category_count.
  @Public()
  @Get()
  async listEvents() {
    const items = await this.events.listPublicEvents();
    return items.map(toPublicEventResponse);
  }

  // Trả một giải đang hiện; giải ẩn hoặc không có đều 404 EVENT_NOT_FOUND.
  @Public()
  @Get(':id')
  async getEvent(@Param('id', ParseDbIdPipe) id: number) {
    return toPublicEventResponse(await this.events.getPublicEvent(id));
  }
}

// CMS của BTC quản lý giải đấu. Quyền của từng route nằm trong danh mục @org/contracts/permissions.
@Controller('admin/events')
export class AdminEventsController {
  constructor(private readonly events: EventsService) {}

  // Trả một trang giải (mặc định 20 dòng, bắt đầu muộn nhất trước, gồm cả giải ẩn), lọc theo search, status, is_public.
  @AdminRoute('EVENTS_LIST')
  @Get()
  async listEvents(@Query() query: ListEventsQueryDto) {
    const result = await this.events.listEvents({
      page: query.page ?? 1,
      limit: query.limit ?? LIST_DEFAULT_PAGE_SIZE,
      search: query.search,
      status: query.status,
      isPublic: query.is_public,
    });
    return {
      items: result.items.map(toAdminEventResponse),
      total: result.total,
      page: result.page,
      limit: result.limit,
    };
  }

  // Trả chi tiết một giải, kể cả giải ẩn; không có thì 404.
  @AdminRoute('EVENTS_DETAIL')
  @Get(':id')
  async getEvent(@Param('id', ParseDbIdPipe) id: number) {
    return toAdminEventResponse(await this.events.getEvent(id));
  }

  // Tạo giải, trả giải vừa tạo (201); mốc đăng ký sai thì 400, tên trùng thì 409.
  @AdminRoute('EVENTS_CREATE')
  @Post()
  async createEvent(@Body() dto: CreateEventDto) {
    return toAdminEventResponse(
      await this.events.createEvent({
        name: dto.name,
        startTime: parseIsoDate(dto.start_time),
        locationName: dto.location_name,
        locationAddress: dto.location_address,
        posterUrl: dto.poster_url,
        status: dto.status,
        isPublic: dto.is_public,
        registrationOpenAt: parseIsoDate(dto.registration_open_at ?? null),
        registrationCloseAt: parseIsoDate(dto.registration_close_at ?? null),
      }),
    );
  }

  // Sửa giải (gồm đổi status để kết thúc giải, is_public để ẩn/hiện), trả giải sau khi sửa; body rỗng thì 400, không có thì 404.
  @AdminRoute('EVENTS_UPDATE')
  @Patch(':id')
  async updateEvent(
    @Param('id', ParseDbIdPipe) id: number,
    @Body() dto: UpdateEventDto,
  ) {
    const changes: IEventChanges = {};
    if (dto.name !== undefined) changes.name = dto.name;
    if (dto.start_time !== undefined) {
      changes.startTime = parseIsoDate(dto.start_time);
    }
    if (dto.location_name !== undefined)
      changes.locationName = dto.location_name;
    if (dto.location_address !== undefined) {
      changes.locationAddress = dto.location_address;
    }
    if (dto.poster_url !== undefined) changes.posterUrl = dto.poster_url;
    if (dto.status !== undefined) changes.status = dto.status;
    if (dto.is_public !== undefined) changes.isPublic = dto.is_public;
    if (dto.registration_open_at !== undefined) {
      changes.registrationOpenAt = parseIsoDate(dto.registration_open_at);
    }
    if (dto.registration_close_at !== undefined) {
      changes.registrationCloseAt = parseIsoDate(dto.registration_close_at);
    }
    return toAdminEventResponse(await this.events.updateEvent(id, changes));
  }

  // Xóa mềm giải, trả 204; không có thì 404, còn hạng mục thì 409 EVENT_HAS_CATEGORIES.
  @AdminRoute('EVENTS_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteEvent(@Param('id', ParseDbIdPipe) id: number) {
    await this.events.deleteEvent(id);
  }
}

// Đổi giải sang response cho fan: chỉ trường công khai (không có is_public, created_at...).
function toPublicEventResponse({
  event,
  categoryCount,
}: IEventWithCategoryCount) {
  return {
    id: event.id,
    name: event.name,
    start_time: event.startTime,
    location_name: event.locationName,
    location_address: event.locationAddress,
    poster_url: event.posterUrl,
    status: event.status,
    registration_open_at: event.registrationOpenAt,
    registration_close_at: event.registrationCloseAt,
    category_count: categoryCount,
    schedule_published_at: event.schedulePublishedAt,
  };
}

// Đổi giải sang response cho admin (snake_case, đủ trường).
function toAdminEventResponse({
  event,
  categoryCount,
}: IEventWithCategoryCount) {
  return {
    ...toPublicEventResponse({ event, categoryCount }),
    is_public: event.isPublic,
    created_at: event.createdAt,
    updated_at: event.updatedAt,
  };
}
