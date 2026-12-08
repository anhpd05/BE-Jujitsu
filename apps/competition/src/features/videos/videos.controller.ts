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
import { AdminRoute } from '@org/guards/auth.guard';
import { ParseObjectIdPipe } from '../../common/object-id.pipe';
import { CreateVideoDto } from './dto/create-video.dto';
import { UpdateVideoDto } from './dto/update-video.dto';
import { VideoMetadataQueryDto } from './dto/video-metadata-query.dto';
import type { VideoRecord } from './schemas/video.schema';
import type { IVideoChanges } from './types/videos.types';
import { VideosService } from './videos.service';

// CMS: video YouTube của BTC. Quyền của từng route nằm trong danh mục @org/contracts/permissions.
@Controller('admin/videos')
export class AdminVideosController {
  constructor(private readonly videos: VideosService) {}

  // Trả mọi video (cả video ẩn) theo thứ tự hiển thị, không phân trang.
  @AdminRoute('VIDEOS_LIST')
  @Get()
  async listVideos() {
    const items = await this.videos.listVideos();
    return items.map(toVideoResponse);
  }

  // Lấy tiêu đề và kênh của link YouTube để điền sẵn vào form; link không có thì 404, YouTube lỗi thì 502.
  @AdminRoute('VIDEOS_METADATA')
  @Get('metadata')
  async fetchMetadata(@Query() query: VideoMetadataQueryDto) {
    const metadata = await this.videos.fetchMetadata(query.url);
    return {
      title: metadata.title,
      channel: metadata.channel,
      thumbnail_url: metadata.thumbnailUrl,
    };
  }

  // Đăng video (201); giải hoặc VĐV gắn kèm không có thì 404.
  @AdminRoute('VIDEOS_CREATE')
  @Post()
  async createVideo(@Body() dto: CreateVideoDto) {
    return toVideoResponse(
      await this.videos.createVideo({
        url: dto.url,
        title: dto.title,
        category: dto.category,
        displayOrder: dto.display_order,
        isFeatured: dto.is_featured,
        isActive: dto.is_active,
        eventId: dto.event_id,
        athleteId: dto.athlete_id,
        matchId: dto.match_id,
      }),
    );
  }

  // Sửa video, trả video sau khi sửa; body rỗng thì 400, không có thì 404.
  @AdminRoute('VIDEOS_UPDATE')
  @Patch(':id')
  async updateVideo(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateVideoDto,
  ) {
    const changes: IVideoChanges = {};
    if (dto.url !== undefined) changes.url = dto.url;
    if (dto.title !== undefined) changes.title = dto.title;
    if (dto.category !== undefined) changes.category = dto.category;
    if (dto.display_order !== undefined) {
      changes.displayOrder = dto.display_order;
    }
    if (dto.is_featured !== undefined) changes.isFeatured = dto.is_featured;
    if (dto.is_active !== undefined) changes.isActive = dto.is_active;
    if (dto.event_id !== undefined) changes.eventId = dto.event_id;
    if (dto.athlete_id !== undefined) changes.athleteId = dto.athlete_id;
    if (dto.match_id !== undefined) changes.matchId = dto.match_id;
    return toVideoResponse(await this.videos.updateVideo(id, changes));
  }

  // Xóa mềm video, trả 204; không có thì 404 VIDEO_NOT_FOUND.
  @AdminRoute('VIDEOS_DELETE')
  @Delete(':id')
  @HttpCode(204)
  async deleteVideo(@Param('id', ParseObjectIdPipe) id: string) {
    await this.videos.deleteVideo(id);
  }
}

// Đổi video sang response cho admin (snake_case).
function toVideoResponse(video: VideoRecord) {
  return {
    id: video._id.toString(),
    title: video.title,
    url: video.url,
    category: video.category,
    display_order: video.displayOrder,
    is_featured: video.isFeatured,
    is_active: video.isActive,
    view_count: video.viewCount,
    event_id: video.eventId,
    athlete_id: video.athleteId,
    match_id: video.matchId,
    created_at: video.createdAt,
    updated_at: video.updatedAt,
  };
}
