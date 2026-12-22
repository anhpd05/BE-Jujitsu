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
import { ParseObjectIdPipe } from '../../common/object-id.pipe';
import { AnnouncementsService } from './announcements.service';
import { CreateAnnouncementDto } from './dto/create-announcement.dto';
import { UpdateAnnouncementDto } from './dto/update-announcement.dto';
import type { AnnouncementRecord } from './schemas/announcement.schema';
import type { IAnnouncementChanges } from './types/announcements.types';

// App và trang công khai của fan: thông báo đang hiện của giải đang công khai, không cần đăng nhập.
@Controller('public/events/:eventId/announcements')
export class PublicAnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  // Trả thông báo đang hiện theo thứ tự hiển thị; giải ẩn hoặc không có thì 404 EVENT_NOT_FOUND.
  @Public()
  @Get()
  async listAnnouncements(@Param('eventId', ParseDbIdPipe) eventId: number) {
    const items = await this.announcements.listPublicAnnouncements(eventId);
    return items.map(toPublicAnnouncementResponse);
  }
}

// CMS: danh sách và đăng thông báo của một giải. Quyền nằm trong danh mục @org/contracts/permissions.
@Controller('admin/events/:eventId/announcements')
export class AdminEventAnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  // Trả mọi thông báo của giải (cả thông báo ẩn) theo thứ tự hiển thị; giải không có thì 404.
  @AdminRoute('ANNOUNCEMENTS_LIST')
  @Get()
  async listAnnouncements(@Param('eventId', ParseDbIdPipe) eventId: number) {
    const items = await this.announcements.listAnnouncements(eventId);
    return items.map(toAdminAnnouncementResponse);
  }

  // Đăng thông báo (201), gửi thông báo đẩy nếu send_push=true; push_status trong response cho biết gửi được chưa.
  @AdminRoute('ANNOUNCEMENTS_CREATE')
  @Post()
  async createAnnouncement(
    @Param('eventId', ParseDbIdPipe) eventId: number,
    @Body() dto: CreateAnnouncementDto,
  ) {
    return toAdminAnnouncementResponse(
      await this.announcements.createAnnouncement(eventId, {
        type: dto.type,
        title: dto.title,
        body: dto.body,
        imageUrl: dto.image_url,
        athleteId: dto.athlete_id,
        matchId: dto.match_id,
        isVisible: dto.is_visible,
        position: dto.position,
        sendPush: dto.send_push,
      }),
    );
  }
}

// CMS: sửa, xóa, gửi lại thông báo đẩy của một thông báo.
@Controller('admin/announcements')
export class AdminAnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  // Sửa thông báo (gồm is_visible, position), trả thông báo sau khi sửa; body rỗng thì 400, không có thì 404.
  @AdminRoute('ANNOUNCEMENTS_UPDATE')
  @Patch(':id')
  async updateAnnouncement(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateAnnouncementDto,
  ) {
    const changes: IAnnouncementChanges = {};
    if (dto.type !== undefined) changes.type = dto.type;
    if (dto.title !== undefined) changes.title = dto.title;
    if (dto.body !== undefined) changes.body = dto.body;
    if (dto.image_url !== undefined) changes.imageUrl = dto.image_url;
    if (dto.athlete_id !== undefined) changes.athleteId = dto.athlete_id;
    if (dto.match_id !== undefined) changes.matchId = dto.match_id;
    if (dto.is_visible !== undefined) changes.isVisible = dto.is_visible;
    if (dto.position !== undefined) changes.position = dto.position;
    return toAdminAnnouncementResponse(
      await this.announcements.updateAnnouncement(id, changes),
    );
  }

  // Xóa mềm thông báo, trả 204; không có thì 404.
  @AdminRoute('ANNOUNCEMENTS_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteAnnouncement(@Param('id', ParseObjectIdPipe) id: string) {
    await this.announcements.deleteAnnouncement(id);
  }

  // Gửi thông báo đẩy của thông báo chưa gửi được; trả thông báo kèm push_status mới. Đã gửi rồi thì 409.
  @AdminRoute('ANNOUNCEMENTS_PUSH')
  @Post(':id/push')
  @HttpCode(200)
  async pushAnnouncement(@Param('id', ParseObjectIdPipe) id: string) {
    return toAdminAnnouncementResponse(
      await this.announcements.pushAnnouncement(id),
    );
  }
}

// Đổi thông báo sang response cho fan: chỉ trường công khai.
function toPublicAnnouncementResponse(announcement: AnnouncementRecord) {
  return {
    id: announcement._id.toString(),
    event_id: announcement.eventId,
    type: announcement.type,
    title: announcement.title,
    body: announcement.body,
    image_url: announcement.imageUrl,
    athlete_id: announcement.athleteId ?? null,
    match_id: announcement.matchId ?? null,
    created_at: announcement.createdAt,
  };
}

// Đổi thông báo sang response cho admin (snake_case, đủ trường gồm trạng thái gửi đẩy).
function toAdminAnnouncementResponse(announcement: AnnouncementRecord) {
  return {
    ...toPublicAnnouncementResponse(announcement),
    display_order: announcement.displayOrder,
    is_visible: announcement.isVisible,
    push_status: announcement.pushStatus,
    pushed_at: announcement.pushedAt,
    updated_at: announcement.updatedAt,
  };
}
