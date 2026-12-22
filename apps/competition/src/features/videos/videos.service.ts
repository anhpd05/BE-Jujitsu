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
import { Athlete } from '../athletes/entities/athlete.entity';
import { Event } from '../events/entities/event.entity';
import { Video, type VideoRecord } from './schemas/video.schema';
import type {
  IPublicVideoFilter,
  IVideoChanges,
  IVideoCreateInput,
  IYoutubeMetadata,
} from './types/videos.types';
import { YoutubeMetadataService } from './youtube-metadata.service';

// Video YouTube do BTC đăng (Mongo). Xóa là xóa mềm: mọi truy vấn tự lọc deletedAt: null.
@Injectable()
export class VideosService {
  constructor(
    @InjectModel(Video.name) private readonly videos: Model<Video>,
    @InjectRepository(Event) private readonly events: Repository<Event>,
    @InjectRepository(Athlete) private readonly athletes: Repository<Athlete>,
    private readonly youtube: YoutubeMetadataService,
  ) {}

  // Trả mọi video chưa xóa theo thứ tự hiển thị (nhỏ trước), cùng thứ tự thì mới đăng trước.
  listVideos(): Promise<VideoRecord[]> {
    return this.videos
      .find({ deletedAt: null })
      .sort({ displayOrder: 1, createdAt: -1 })
      .lean<VideoRecord[]>();
  }

  // Trả một trang video fan xem được: nổi bật trước, rồi theo thứ tự hiển thị, cùng thứ tự thì mới đăng trước.
  async listPublicVideos(
    filter: IPublicVideoFilter,
  ): Promise<IPage<VideoRecord>> {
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
    return { items, total, page: filter.page, limit: filter.limit };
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
  async createVideo(input: IVideoCreateInput): Promise<VideoRecord> {
    await this.assertLinksExist(input.eventId, input.athleteId);
    const created = await this.videos.create({
      url: input.url,
      title: input.title,
      category: input.category ?? '',
      displayOrder: input.displayOrder ?? 0,
      isFeatured: input.isFeatured ?? false,
      isActive: input.isActive ?? true,
      eventId: input.eventId ?? null,
      athleteId: input.athleteId ?? null,
      matchId: input.matchId ?? null,
    });
    // Đọc lại bằng lean() để có đủ createdAt, updatedAt do timestamps ghi.
    return this.findOrThrow(created._id.toString());
  }

  // Sửa video chưa xóa, trả video sau khi sửa; body rỗng thì 400 EMPTY_UPDATE, không có thì 404 VIDEO_NOT_FOUND.
  async updateVideo(id: string, changes: IVideoChanges): Promise<VideoRecord> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    await this.assertLinksExist(changes.eventId, changes.athleteId);
    const result = await this.videos.updateOne(
      { _id: id, deletedAt: null },
      { $set: changes },
    );
    if (result.matchedCount === 0)
      throw new NotFoundException('VIDEO_NOT_FOUND');
    return this.findOrThrow(id);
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
    if (
      athleteId != null &&
      !(await this.athletes.existsBy({ id: athleteId }))
    ) {
      throw new NotFoundException('ATHLETE_NOT_FOUND');
    }
  }
}
