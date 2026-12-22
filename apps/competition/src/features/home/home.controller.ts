import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '@org/guards/auth.guard';
import { toYoutubeFields } from '../videos/videos.utils';
import { HomeService } from './home.service';
import type { IHomeFeed } from './types/home.types';

// Trang chủ app khán giả: một request lấy đủ giải sắp tới, tổng kết giải, VĐV nổi bật, video nổi bật và tin mới.
@Controller('public/home')
export class PublicHomeController {
  constructor(private readonly home: HomeService) {}

  // Trả feed trang chủ; client và CDN được giữ 60 giây (bằng thời gian cache trong process).
  @Public()
  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  async getHome() {
    return toHomeResponse(await this.home.getHomeFeed());
  }
}

// Đổi feed sang tên trường snake_case của API; liệt kê từng trường để không lộ trường ngoài hợp đồng.
export function toHomeResponse(feed: IHomeFeed) {
  const { upcomingEvent, recap, spotlight } = feed;
  return {
    upcoming_event: upcomingEvent && {
      id: upcomingEvent.id,
      name: upcomingEvent.name,
      status: upcomingEvent.status,
      start_time: upcomingEvent.startTime,
      location_name: upcomingEvent.locationName,
      location_address: upcomingEvent.locationAddress,
      poster_url: upcomingEvent.posterUrl,
    },
    recent_recap: recap && {
      event_id: recap.event.id,
      name: recap.event.name,
      start_time: recap.event.startTime,
      standings: recap.standings.map((row, index) => ({
        rank: index + 1,
        name: row.name,
        short_name: row.shortName,
        gold: row.gold,
        silver: row.silver,
        bronze: row.bronze,
      })),
    },
    athlete_spotlight: spotlight && {
      id: spotlight.id,
      full_name: spotlight.fullName,
      club_name: spotlight.clubName,
      avatar_url: spotlight.avatarUrl,
      gold_medals: spotlight.goldMedals,
      finished_matches: spotlight.finishedMatches,
      first_year: spotlight.firstYear,
    },
    featured_videos: feed.featuredVideos.map((video) => ({
      id: video._id.toString(),
      title: video.title,
      url: video.url,
      ...toYoutubeFields(video.url),
      view_count: video.viewCount,
      event_id: video.eventId,
    })),
    news: feed.news.map((item) => ({
      id: item._id.toString(),
      event_id: item.eventId,
      type: item.type,
      title: item.title,
      body: item.body,
      image_url: item.imageUrl,
      athlete_id: item.athleteId ?? null,
      match_id: item.matchId ?? null,
      created_at: item.createdAt,
    })),
  };
}
