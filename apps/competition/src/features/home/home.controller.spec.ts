import { Types } from 'mongoose';
import type { AnnouncementRecord } from '../announcements/schemas/announcement.schema';
import type { Event } from '../events/entities/event.entity';
import type { IMedalTallyRow } from '../results/types/results.types';
import type { VideoRecord } from '../videos/schemas/video.schema';
import { toHomeResponse } from './home.controller';
import type { IHomeFeed, IHomeSpotlight } from './types/home.types';

const VIDEO_ID = new Types.ObjectId('65f0c0ffee0000000000000b');
const NEWS_ID = new Types.ObjectId('65f0c0ffee0000000000000c');
const START = new Date('2026-12-20T01:00:00.000Z');

// Giải mang đủ cột của entity (kể cả cột nội bộ): mapper chỉ được lấy trường trong hợp đồng.
const EVENT = {
  id: 15,
  name: 'Giải Jujitsu mở rộng',
  status: 'UPCOMING',
  startTime: START,
  locationName: 'Cung thể thao Tiên Sơn',
  locationAddress: 'Đà Nẵng',
  posterUrl: 'https://res.cloudinary.com/x/poster.jpg',
  isPublic: true,
  registrationOpenAt: null,
} as unknown as Event;

// Spotlight lẫn trường nhạy cảm (như khi ai đó lỡ truyền entity Athlete): mapper vẫn không được trả ra.
const SPOTLIGHT = {
  id: 41,
  fullName: 'Nguyễn Văn An',
  clubName: 'CLB Hải Châu',
  avatarUrl: null,
  goldMedals: 2,
  finishedMatches: 4,
  firstYear: 2025,
  cccd: '001200000000',
  dob: '2000-01-01',
} as IHomeSpotlight;

const FEED: IHomeFeed = {
  upcomingEvent: EVENT,
  recap: {
    event: { ...EVENT, id: 9, status: 'ENDED' } as Event,
    standings: [
      {
        unitId: 3,
        name: 'CLB Hải Châu',
        shortName: 'HCH',
        color: '#fff',
        gold: 2,
        silver: 1,
        bronze: 0,
        total: 3,
      } as IMedalTallyRow,
    ],
  },
  spotlight: SPOTLIGHT,
  featuredVideos: [
    {
      _id: VIDEO_ID,
      title: 'Chung kết 62kg',
      url: 'https://youtu.be/abc',
      viewCount: 12,
      eventId: 9,
      athleteId: 41,
      isFeatured: true,
    } as unknown as VideoRecord,
  ],
  news: [
    {
      _id: NEWS_ID,
      eventId: 9,
      type: 'RESULT',
      title: 'Kết quả',
      body: 'Nội dung',
      imageUrl: null,
      createdAt: START,
      pushStatus: 'SENT',
    } as unknown as AnnouncementRecord,
  ],
};

describe('toHomeResponse', () => {
  it('trả đúng các khóa của hợp đồng, không thêm trường nội bộ', () => {
    const response = toHomeResponse(FEED);

    expect(Object.keys(response)).toEqual([
      'upcoming_event',
      'recent_recap',
      'athlete_spotlight',
      'featured_videos',
      'news',
    ]);
    expect(response.upcoming_event).toEqual({
      id: 15,
      name: 'Giải Jujitsu mở rộng',
      status: 'UPCOMING',
      start_time: START,
      location_name: 'Cung thể thao Tiên Sơn',
      location_address: 'Đà Nẵng',
      poster_url: 'https://res.cloudinary.com/x/poster.jpg',
    });
    expect(response.recent_recap).toEqual({
      event_id: 9,
      name: 'Giải Jujitsu mở rộng',
      start_time: START,
      standings: [
        {
          rank: 1,
          name: 'CLB Hải Châu',
          short_name: 'HCH',
          gold: 2,
          silver: 1,
          bronze: 0,
        },
      ],
    });
    expect(Object.keys(response.athlete_spotlight ?? {})).toEqual([
      'id',
      'full_name',
      'club_name',
      'avatar_url',
      'gold_medals',
      'finished_matches',
      'first_year',
    ]);
    expect(response.featured_videos).toEqual([
      {
        id: VIDEO_ID.toString(),
        title: 'Chung kết 62kg',
        url: 'https://youtu.be/abc',
        youtube_id: 'abc',
        thumbnail_url: 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
        view_count: 12,
        event_id: 9,
      },
    ]);
    expect(response.news).toEqual([
      {
        id: NEWS_ID.toString(),
        event_id: 9,
        type: 'RESULT',
        title: 'Kết quả',
        body: 'Nội dung',
        image_url: null,
        athlete_id: null,
        match_id: null,
        created_at: START,
      },
    ]);
  });

  it('không lộ CCCD, ngày sinh dù dữ liệu vào có lẫn', () => {
    const json = JSON.stringify(toHomeResponse(FEED));

    expect(json).not.toContain('cccd');
    expect(json).not.toContain('dob');
    expect(json).not.toContain('001200000000');
  });

  it('phần trống trả null hoặc mảng rỗng', () => {
    expect(
      toHomeResponse({
        upcomingEvent: null,
        recap: null,
        spotlight: null,
        featuredVideos: [],
        news: [],
      }),
    ).toEqual({
      upcoming_event: null,
      recent_recap: null,
      athlete_spotlight: null,
      featured_videos: [],
      news: [],
    });
  });
});
