import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import type { Model, QueryFilter } from 'mongoose';
import { Repository } from 'typeorm';
import type { IPage } from '../../common/types';
import { ContentLinksService } from '../content-links/content-links.service';
import { Event } from '../events/entities/event.entity';
import { Video, type VideoRecord } from './schemas/video.schema';
import type {
  IPublicVideoFilter,
  IVideoChanges,
  IVideoCreateInput,
  IVideoWithMatchLabel,
  IYoutubeMetadata,
} from './types/videos.types';
import { matchIdOf } from './videos.utils';
import { YoutubeMetadataService } from './youtube-metadata.service';

// Video YouTube do BTC đăng (Mongo). Xóa là xóa mềm: mọi truy vấn tự lọc deletedAt: null.
@Injectable()
export class VideosService {
  constructor(
    @InjectModel(Video.name) private readonly videos: Model<Video>,
    @InjectRepository(Event) private readonly events: Repository<Event>,
    private readonly links: ContentLinksService,
    private readonly youtube: YoutubeMetadataService,
  ) {}

  // Trả mọi video chưa xóa theo thứ tự hiển thị (nhỏ trước), cùng thứ tự thì mới đăng trước.
  async listVideos(): Promise<IVideoWithMatchLabel[]> {
    return this.withMatchLabels(
      await this.videos
        .find({ deletedAt: null })
        .sort({ displayOrder: 1, createdAt: -1 })
        .lean<VideoRecord[]>(),
    );
  }

  // Trả một trang video fan xem được: nổi bật trước, rồi theo thứ tự hiển thị, cùng thứ tự thì mới đăng trước.
  async listPublicVideos(
    filter: IPublicVideoFilter,
  ): Promise<IPage<IVideoWithMatchLabel>> {
    const conditions: QueryFilter<Video>[] = [await this.visibleToFans()];
    if (filter.eventId !== undefined)
      conditions.push({ eventId: filter.eventId });
    if (filter.athleteId !== undefined)
      conditions.push({ athleteId: filter.athleteId });
    if (filter.category !== undefined)
      conditions.push({ category: filter.category });
    if (filter.isFeatured !== undefined)
      conditions.push({ isFeatured: filter.isFeatured });
    const where: QueryFilter<Video> = { $and: conditions };
    const [items, total] = await Promise.all([
      this.videos
        .find(where)
        // Thêm _id để thứ tự luôn cố định: lật trang không lặp hay sót video.
        .sort({ isFeatured: -1, displayOrder: 1, createdAt: -1, _id: -1 })
        .skip((filter.page - 1) * filter.limit)
        .limit(filter.limit)
        .lean<VideoRecord[]>(),
      this.videos.countDocuments(where),
    ]);
    return {
      items: await this.withMatchLabels(items),
      total,
      page: filter.page,
      limit: filter.limit,
    };
  }

  // Cộng một lượt xem cho video fan đang xem được; ẩn, đã xóa hoặc thuộc giải ẩn thì 404 VIDEO_NOT_FOUND.
  async addView(id: string): Promise<void> {
    const result = await this.videos.updateOne(
      { $and: [{ _id: id }, await this.visibleToFans()] },
      { $inc: { viewCount: 1 } },
      // Lượt xem không phải lần sửa của BTC nên giữ nguyên updatedAt.
      { timestamps: false },
    );
    if (result.matchedCount === 0)
      throw new NotFoundException('VIDEO_NOT_FOUND');
  }

  // Đăng video, trả video vừa tạo; giải hoặc VĐV gắn kèm không có thì 404 EVENT_NOT_FOUND / ATHLETE_NOT_FOUND.
  // Gắn trận: xem resolveEventOfMatch.
  async createVideo(input: IVideoCreateInput): Promise<IVideoWithMatchLabel> {
    await this.assertLinksExist(input.eventId, input.athleteId);
    const matchId = input.matchId ?? null;
    const eventId = await this.resolveEventOfMatch(
      matchId,
      input.eventId ?? null,
    );
    const created = await this.videos.create({
      url: input.url,
      title: input.title,
      category: input.category ?? '',
      displayOrder: input.displayOrder ?? 0,
      isFeatured: input.isFeatured ?? false,
      isActive: input.isActive ?? true,
      eventId,
      athleteId: input.athleteId ?? null,
      matchId: matchId === null ? null : String(matchId),
    });
    // Đọc lại bằng lean() để có đủ createdAt, updatedAt do timestamps ghi.
    return this.getWithMatchLabel(created._id.toString());
  }

  // Sửa video chưa xóa, trả video sau khi sửa; body rỗng thì 400 EMPTY_UPDATE, không có thì 404 VIDEO_NOT_FOUND.
  // Chỉ kiểm lại trận khi giải hoặc trận đổi: trận cũ bị xóa do bốc thăm lại không được chặn BTC sửa tiêu đề.
  async updateVideo(
    id: string,
    changes: IVideoChanges,
  ): Promise<IVideoWithMatchLabel> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    const current = await this.findOrThrow(id);
    await this.assertLinksExist(changes.eventId, changes.athleteId);
    const { matchId: newMatchId, ...fields } = changes;
    const matchId = newMatchId === undefined ? matchIdOf(current) : newMatchId;
    const eventId =
      fields.eventId === undefined ? current.eventId : fields.eventId;
    const set: Partial<Video> = { ...fields };
    if (matchId !== matchIdOf(current) || eventId !== current.eventId) {
      set.eventId = await this.resolveEventOfMatch(matchId, eventId);
    }
    if (newMatchId !== undefined) {
      set.matchId = newMatchId === null ? null : String(newMatchId);
    }
    const result = await this.videos.updateOne(
      { _id: id, deletedAt: null },
      { $set: set },
    );
    if (result.matchedCount === 0)
      throw new NotFoundException('VIDEO_NOT_FOUND');
    return this.getWithMatchLabel(id);
  }

  // Xóa mềm video; không có thì 404 VIDEO_NOT_FOUND.
  async deleteVideo(id: string): Promise<void> {
    const result = await this.videos.updateOne(
      { _id: id, deletedAt: null },
      { $set: { deletedAt: new Date() } },
    );
    if (result.matchedCount === 0)
      throw new NotFoundException('VIDEO_NOT_FOUND');
  }

  // Lấy tên video và kênh từ YouTube để điền sẵn vào form; xem YoutubeMetadataService cho các mã lỗi.
  fetchMetadata(videoUrl: string): Promise<IYoutubeMetadata> {
    return this.youtube.fetchMetadata(videoUrl);
  }

  // Điều kiện video fan xem được: đang hiện, chưa xóa, không gắn giải hoặc gắn giải công khai (cùng luật với trang chủ).
  private async visibleToFans(): Promise<QueryFilter<Video>> {
    const publicEvents = await this.events.find({
      where: { isPublic: true },
      select: { id: true },
    });
    return {
      isActive: true,
      deletedAt: null,
      $or: [
        { eventId: null },
        { eventId: { $in: publicEvents.map((event) => event.id) } },
      ],
    };
  }

  // Trả một video chưa xóa; không có thì 404 VIDEO_NOT_FOUND.
  private async findOrThrow(id: string): Promise<VideoRecord> {
    const video = await this.videos
      .findOne({ _id: id, deletedAt: null })
      .lean<VideoRecord>();
    if (!video) throw new NotFoundException('VIDEO_NOT_FOUND');
    return video;
  }

  // Kiểm giải và VĐV được gắn (nếu có) tồn tại ở Postgres; undefined hoặc null là không gắn nên bỏ qua.
  private async assertLinksExist(
    eventId: number | null | undefined,
    athleteId: number | null | undefined,
  ): Promise<void> {
    if (eventId != null && !(await this.events.existsBy({ id: eventId }))) {
      throw new NotFoundException('EVENT_NOT_FOUND');
    }
    await this.links.assertAthleteExists(athleteId);
  }

  // Giải sẽ lưu cho video: gắn trận mà chưa gắn giải thì lấy giải của trận. Trận không có → 404 MATCH_NOT_FOUND, trận khác
  // giải → 400 MATCH_EVENT_MISMATCH.
  private async resolveEventOfMatch(
    matchId: number | null,
    eventId: number | null,
  ): Promise<number | null> {
    return matchId === null
      ? eventId
      : this.links.resolveMatchEvent(matchId, eventId);
  }

  // Đọc lại một video sau khi ghi, kèm nhãn trận.
  private async getWithMatchLabel(id: string): Promise<IVideoWithMatchLabel> {
    const [item] = await this.withMatchLabels([await this.findOrThrow(id)]);
    return item;
  }

  // Ghép nhãn trận vào danh sách video, đọc mọi trận trong một truy vấn.
  private async withMatchLabels(
    videos: readonly VideoRecord[],
  ): Promise<IVideoWithMatchLabel[]> {
    const labels = await this.links.findMatchLabels(videos.map(matchIdOf));
    return videos.map((video) => ({
      video,
      matchLabel: labels.get(matchIdOf(video) ?? 0) ?? null,
    }));
  }
}
