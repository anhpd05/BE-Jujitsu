import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import type { Model } from 'mongoose';
import { Repository } from 'typeorm';
import { Athlete } from '../athletes/entities/athlete.entity';
import { Event } from '../events/entities/event.entity';
import { Video, type VideoRecord } from './schemas/video.schema';
import type {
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
