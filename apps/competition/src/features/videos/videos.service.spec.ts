import { NotFoundException } from '@nestjs/common';
import { type Model, Types } from 'mongoose';
import type { Repository } from 'typeorm';
import type { ContentLinksService } from '../content-links/content-links.service';
import type { Event } from '../events/entities/event.entity';
import type { Video, VideoRecord } from './schemas/video.schema';
import { VideosService } from './videos.service';
import { toPublicVideoResponse, youtubeIdOf } from './videos.utils';
import type { YoutubeMetadataService } from './youtube-metadata.service';

const VIDEO_ID = '65f0c0ffee0000000000000b';
// Điều kiện chung của mọi API công khai khi giải 9 và 41 đang công khai.
const VISIBLE = {
  isActive: true,
  deletedAt: null,
  $or: [{ eventId: null }, { eventId: { $in: [9, 41] } }],
};

// Dựng VideosService với Model Mongo và Repository giả; `matchedCount` = số video khớp khi cộng lượt xem.
function createVideosServiceWithMocks(
  matchedCount = 1,
  current: Partial<VideoRecord> = {},
) {
  const query = {
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn(async () => [{ title: 'A', matchId: '351' }]),
  };
  const videos = {
    find: jest.fn(() => query),
    findOne: jest.fn(() => ({ lean: async () => current })),
    create: jest.fn(async () => ({ _id: new Types.ObjectId(VIDEO_ID) })),
    countDocuments: jest.fn(async () => 25),
    updateOne: jest.fn(async () => ({ matchedCount })),
  };
  const events = {
    find: jest.fn(async () => [{ id: 9 }, { id: 41 }]),
    existsBy: jest.fn(async () => true),
  };
  const links = {
    assertAthleteExists: jest.fn(async () => undefined),
    resolveMatchEvent: jest.fn(async () => 41),
    findMatchLabels: jest.fn(async () => new Map([[351, '#1 · Nam 62kg']])),
  };
  const service = new VideosService(
    videos as unknown as Model<Video>,
    events as unknown as Repository<Event>,
    links as unknown as ContentLinksService,
    {} as YoutubeMetadataService,
  );
  return { service, videos, events, query, links };
}

describe('VideosService.listPublicVideos', () => {
  it('không lọc: chỉ lấy video đang hiện, không gắn giải hoặc gắn giải công khai', async () => {
    const { service, videos, events } = createVideosServiceWithMocks();
    const page = await service.listPublicVideos({ page: 1, limit: 20 });
    expect(events.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isPublic: true } }),
    );
    expect(videos.find).toHaveBeenCalledWith({ $and: [VISIBLE] });
    expect(page).toEqual({
      items: [
        {
          video: { title: 'A', matchId: '351' },
          matchLabel: '#1 · Nam 62kg',
        },
      ],
      total: 25,
      page: 1,
      limit: 20,
    });
  });

  it('lọc theo giải vẫn giữ điều kiện công khai nên không lộ video của giải ẩn', async () => {
    const { service, videos, query } = createVideosServiceWithMocks();
    await service.listPublicVideos({
      eventId: 7,
      athleteId: 12,
      category: 'Highlight',
      isFeatured: false,
      page: 3,
      limit: 10,
    });
    expect(videos.find).toHaveBeenCalledWith({
      $and: [
        VISIBLE,
        { eventId: 7 },
        { athleteId: 12 },
        { category: 'Highlight' },
        { isFeatured: false },
      ],
    });
    expect(query.skip).toHaveBeenCalledWith(20);
    expect(query.limit).toHaveBeenCalledWith(10);
  });
});

describe('VideosService.addView', () => {
  it('cộng 1 lượt xem, không đổi updatedAt', async () => {
    const { service, videos } = createVideosServiceWithMocks();
    await service.addView(VIDEO_ID);
    expect(videos.updateOne).toHaveBeenCalledWith(
      { $and: [{ _id: VIDEO_ID }, VISIBLE] },
      { $inc: { viewCount: 1 } },
      { timestamps: false },
    );
  });

  it('video ẩn, đã xóa hoặc thuộc giải ẩn → 404 VIDEO_NOT_FOUND', async () => {
    const { service } = createVideosServiceWithMocks(0);
    await expect(service.addView(VIDEO_ID)).rejects.toThrow(
      new NotFoundException('VIDEO_NOT_FOUND'),
    );
  });
});

describe('VideosService: gắn trận', () => {
  it('thêm video chỉ gắn trận thì tự lấy giải của trận, lưu id trận dạng chuỗi', async () => {
    const { service, videos, links } = createVideosServiceWithMocks();
    await service.createVideo({
      url: 'https://youtu.be/a',
      title: 'A',
      matchId: 351,
    });
    expect(links.resolveMatchEvent).toHaveBeenCalledWith(351, null);
    expect(videos.create).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: 41, matchId: '351' }),
    );
  });

  it('sửa tiêu đề, gửi lại giải và trận cũ thì không kiểm lại trận', async () => {
    const { service, videos, links } = createVideosServiceWithMocks(1, {
      eventId: 41,
      matchId: '351',
    });
    await service.updateVideo(VIDEO_ID, {
      title: 'Mới',
      eventId: 41,
      matchId: 351,
    });
    expect(links.resolveMatchEvent).not.toHaveBeenCalled();
    expect(videos.updateOne).toHaveBeenCalledWith(expect.anything(), {
      $set: { title: 'Mới', eventId: 41, matchId: '351' },
    });
  });

  it('chỉ đổi giải thì kiểm trận đang gắn với giải mới', async () => {
    const { service, links } = createVideosServiceWithMocks(1, {
      eventId: 41,
      matchId: '351',
    });
    await service.updateVideo(VIDEO_ID, { eventId: 9 });
    expect(links.resolveMatchEvent).toHaveBeenCalledWith(351, 9);
  });
});

describe('youtubeIdOf', () => {
  it.each([
    ['https://www.youtube.com/watch?v=-QcGoiZoFPo', '-QcGoiZoFPo'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['https://example.vn/video', null],
  ])('%s → %s', (url, expected) => {
    expect(youtubeIdOf(url)).toBe(expected);
  });
});

describe('toPublicVideoResponse', () => {
  const video = {
    _id: new Types.ObjectId(VIDEO_ID),
    title: 'Chung kết',
    url: 'https://youtu.be/dQw4w9WgXcQ',
    category: 'Highlight',
    isFeatured: true,
    isActive: true,
    displayOrder: 1,
    viewCount: 3,
    eventId: 41,
    athleteId: null,
    matchId: '351',
    deletedAt: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  } satisfies VideoRecord;

  it('trả id YouTube, ảnh bìa, match_id dạng số; không trả trường nội bộ', () => {
    expect(
      toPublicVideoResponse({ video, matchLabel: '#1 · Nam 62kg' }),
    ).toEqual({
      id: VIDEO_ID,
      title: 'Chung kết',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      youtube_id: 'dQw4w9WgXcQ',
      thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      category: 'Highlight',
      is_featured: true,
      view_count: 3,
      event_id: 41,
      athlete_id: null,
      match_id: 351,
      match_label: '#1 · Nam 62kg',
      created_at: new Date(0),
    });
  });

  it('match_id cũ không phải số thì coi như không gắn trận', () => {
    expect(
      toPublicVideoResponse({
        video: { ...video, matchId: 'm_17' },
        matchLabel: null,
      }).match_id,
    ).toBeNull();
  });
});
