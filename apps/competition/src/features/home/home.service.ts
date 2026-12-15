import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import type { Model } from 'mongoose';
import { MoreThanOrEqual, Repository } from 'typeorm';
import {
  HOME_FEATURED_VIDEO_LIMIT,
  HOME_FEED_CACHE_TTL_MS,
  HOME_NEWS_LIMIT,
  HOME_RECAP_STANDINGS_LIMIT,
} from '../../common/constants';
import { toVnLocal } from '../../common/utils';
import {
  Announcement,
  type AnnouncementRecord,
} from '../announcements/schemas/announcement.schema';
import { AthleteProfilesService } from '../athlete-profiles/athlete-profiles.service';
import type { IAthleteProfile } from '../athlete-profiles/types/athlete-profiles.types';
import { Event } from '../events/entities/event.entity';
import { Registration } from '../registrations/entities/registration.entity';
import { ResultsService } from '../results/results.service';
import type { IEventResults, IPodium } from '../results/types/results.types';
import { Video, type VideoRecord } from '../videos/schemas/video.schema';
import type {
  IHomeFeed,
  IHomeRecapWithSpotlight,
  IHomeSpotlight,
} from './types/home.types';

// Gom dữ liệu trang chủ app (chỉ đọc, chỉ giải công khai). Feed giống nhau cho mọi người nên giữ trong process 60 giây
// và nhiều request cùng lúc chỉ tải một lần; phần nào lỗi thì trả rỗng, các phần khác vẫn trả.
@Injectable()
export class HomeService {
  private readonly logger = new Logger(HomeService.name);
  private cachedFeed: { feed: IHomeFeed; expiresAt: number } | null = null;
  private loadingFeed: Promise<IHomeFeed> | null = null;

  constructor(
    @InjectRepository(Event) private readonly events: Repository<Event>,
    @InjectRepository(Registration)
    private readonly registrations: Repository<Registration>,
    private readonly results: ResultsService,
    private readonly profiles: AthleteProfilesService,
    @InjectModel(Video.name) private readonly videos: Model<Video>,
    @InjectModel(Announcement.name)
    private readonly announcements: Model<Announcement>,
  ) {}

  // Trả feed trang chủ: dùng bản trong cache nếu còn hạn, đang có lần tải thì chờ chung lần đó.
  async getHomeFeed(): Promise<IHomeFeed> {
    // Bước 1: cache còn hạn thì trả luôn.
    if (this.cachedFeed && Date.now() < this.cachedFeed.expiresAt) {
      return this.cachedFeed.feed;
    }
    // Bước 2: đã có request khác đang tải thì dùng chung Promise đó.
    if (this.loadingFeed) return this.loadingFeed;
    // Bước 3: tự tải, xong thì bỏ cờ đang tải (kể cả khi lỗi).
    this.loadingFeed = this.loadFeed();
    try {
      return await this.loadingFeed;
    } finally {
      this.loadingFeed = null;
    }
  }

  // Tải tuần tự từng phần (mỗi lần tải giữ tối đa 1 kết nối DB); có phần lỗi thì không lưu cache để request sau tải lại.
  private async loadFeed(): Promise<IHomeFeed> {
    let hasFailure = false;
    const loadSection = async <T>(
      section: string,
      load: () => Promise<T>,
      fallback: T,
    ): Promise<T> => {
      try {
        return await load();
      } catch (err) {
        hasFailure = true;
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(`home section ${section} failed: ${message}`);
        return fallback;
      }
    };

    const publicEventIds = await loadSection(
      'public-events',
      () => this.findPublicEventIds(),
      [],
    );
    const upcomingEvent = await loadSection(
      'upcoming-event',
      () => this.findUpcomingEvent(),
      null,
    );
    const { recap, spotlight } = await loadSection<IHomeRecapWithSpotlight>(
      'recent-recap',
      () => this.findRecapWithSpotlight(),
      { recap: null, spotlight: null },
    );
    const featuredVideos = await loadSection(
      'featured-videos',
      () => this.findFeaturedVideos(publicEventIds),
      [],
    );
    const news = await loadSection(
      'news',
      () => this.findLatestNews(publicEventIds),
      [],
    );

    const feed: IHomeFeed = {
      upcomingEvent,
      recap,
      spotlight,
      featuredVideos,
      news,
    };
    if (!hasFailure) {
      this.cachedFeed = {
        feed,
        expiresAt: Date.now() + HOME_FEED_CACHE_TTL_MS,
      };
    }
    return feed;
  }

  // Id mọi giải công khai: dùng để lọc video và tin, không lộ nội dung của giải ẩn.
  private async findPublicEventIds(): Promise<number[]> {
    const events = await this.events.find({
      where: { isPublic: true },
      select: { id: true },
    });
    return events.map((e) => e.id);
  }

  // Giải cho card "giải sắp tới": giải đang diễn ra trước, không có thì giải sắp diễn ra gần nhất; không trả giải
  // UPCOMING đã qua ngày (BTC chưa đổi trạng thái).
  private async findUpcomingEvent(): Promise<Event | null> {
    const live = await this.events.findOne({
      where: { isPublic: true, status: 'LIVE' },
      order: { startTime: 'DESC', id: 'DESC' },
    });
    if (live) return live;
    return this.events.findOne({
      where: {
        isPublic: true,
        status: 'UPCOMING',
        startTime: MoreThanOrEqual(new Date()),
      },
      order: { startTime: 'ASC', id: 'ASC' },
    });
  }

  // Tổng kết giải ENDED mới nhất (CLB đầu bảng tổng sắp) và VĐV giành HCV đầu tiên của giải đó.
  private async findRecapWithSpotlight(): Promise<IHomeRecapWithSpotlight> {
    // Bước 1: giải công khai đã kết thúc gần nhất.
    const event = await this.events.findOne({
      where: { isPublic: true, status: 'ENDED' },
      order: { startTime: 'DESC', id: 'DESC' },
    });
    if (!event) return { recap: null, spotlight: null };

    // Bước 2: kết quả chính thức; giải vừa bị ẩn giữa chừng thì coi như không có.
    let results: IEventResults;
    try {
      results = await this.results.getPublicResults(event.id);
    } catch (err) {
      if (err instanceof NotFoundException) {
        return { recap: null, spotlight: null };
      }
      throw err;
    }
    const recap =
      results.tally.length > 0
        ? {
            event,
            standings: results.tally.slice(0, HOME_RECAP_STANDINGS_LIMIT),
          }
        : null;

    // Bước 3: VĐV nổi bật lỗi riêng thì chỉ bỏ VĐV, vẫn giữ tổng kết (vẫn cho cache).
    let spotlight: IHomeSpotlight | null = null;
    try {
      spotlight = await this.findSpotlight(results.podiums);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`home section athlete-spotlight failed: ${message}`);
    }
    return { recap, spotlight };
  }

  // VĐV giành HCV ở hạng mục đầu tiên có HCV; hồ sơ đăng ký có thể đã bị xóa mềm sau giải nên tra cả bản đã xóa.
  private async findSpotlight(
    podiums: readonly IPodium[],
  ): Promise<IHomeSpotlight | null> {
    const gold = podiums.find((p) => p.gold !== null)?.gold;
    if (!gold) return null;
    const registration = await this.registrations.findOne({
      where: { id: gold.registrationId },
      withDeleted: true,
    });
    if (!registration) return null;

    let profile: IAthleteProfile;
    try {
      profile = await this.profiles.getProfile(registration.athleteId);
    } catch (err) {
      if (err instanceof NotFoundException) return null;
      throw err;
    }
    const { athlete, career } = profile;
    return {
      id: athlete.id,
      fullName: athlete.fullName,
      clubName: athlete.club.name,
      avatarUrl: athlete.avatar,
      goldMedals: career.filter((c) => c.medal === 'GOLD').length,
      finishedMatches: career.reduce(
        (sum, c) =>
          sum + c.matches.filter((m) => m.status === 'FINISHED').length,
        0,
      ),
      firstYear: Math.min(
        ...career.map((c) =>
          Number(toVnLocal(c.registration.event.startTime).slice(0, 4)),
        ),
      ),
    };
  }

  // Video nổi bật đang hiện, không gắn giải hoặc gắn giải công khai; thứ tự hiển thị nhỏ trước.
  private findFeaturedVideos(
    publicEventIds: readonly number[],
  ): Promise<VideoRecord[]> {
    return this.videos
      .find({
        isFeatured: true,
        isActive: true,
        deletedAt: null,
        $or: [{ eventId: null }, { eventId: { $in: [...publicEventIds] } }],
      })
      .sort({ displayOrder: 1, _id: 1 })
      .limit(HOME_FEATURED_VIDEO_LIMIT)
      .lean<VideoRecord[]>();
  }

  // Tin mới nhất đang hiện của các giải công khai; không có giải công khai thì không cần hỏi Mongo.
  private async findLatestNews(
    publicEventIds: readonly number[],
  ): Promise<AnnouncementRecord[]> {
    if (publicEventIds.length === 0) return [];
    return this.announcements
      .find({
        eventId: { $in: [...publicEventIds] },
        isVisible: true,
        deletedAt: null,
      })
      .sort({ createdAt: -1, _id: -1 })
      .limit(HOME_NEWS_LIMIT)
      .lean<AnnouncementRecord[]>();
  }
}
