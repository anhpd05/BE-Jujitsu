import { ConflictException } from '@nestjs/common';
import type { PushSender } from '@org/configuration/push.module';
import { type Model, Types } from 'mongoose';
import type { Repository } from 'typeorm';
import { PUSH_BODY_MAX_LENGTH } from '../../common/constants';
import type { ContentLinksService } from '../content-links/content-links.service';
import type { Event } from '../events/entities/event.entity';
import { AnnouncementsService, shortenForPush } from './announcements.service';
import type {
  Announcement,
  AnnouncementRecord,
} from './schemas/announcement.schema';

const ANNOUNCEMENT_ID = new Types.ObjectId('65f0c0ffee0000000000000a');

// Dựng AnnouncementsService với Model Mongo, Repository và PushSender giả. `current` là thông báo tìm thấy, `event` là
// giải của nó; `pushFails` = FCM ném lỗi khi gửi.
function createAnnouncementsServiceWithMocks(options: {
  current: Partial<AnnouncementRecord>;
  event: Partial<Event>;
  pushFails?: boolean;
}) {
  const announcements = {
    findOne: jest.fn(() => ({ lean: async () => options.current })),
    updateOne: jest.fn(async () => ({ modifiedCount: 1 })),
  };
  const events = { findOneBy: jest.fn(async () => options.event) };
  const push = {
    sendToTopic: jest.fn(async () => {
      if (options.pushFails) throw new Error('fcm down');
    }),
  };
  const links = {
    assertAthleteExists: jest.fn(async () => undefined),
    resolveMatchEvent: jest.fn(async () => 5),
  };
  const service = new AnnouncementsService(
    announcements as unknown as Model<Announcement>,
    events as unknown as Repository<Event>,
    push as unknown as PushSender,
    links as unknown as ContentLinksService,
  );
  return { service, announcements, push, links };
}

const VISIBLE_ANNOUNCEMENT: Partial<AnnouncementRecord> = {
  _id: ANNOUNCEMENT_ID,
  eventId: 5,
  type: 'SCHEDULE',
  title: 'Lịch cân',
  body: 'Cân từ 7h',
  imageUrl: null,
  isVisible: true,
  pushStatus: 'NONE',
};
const PUBLIC_EVENT = { id: 5, name: 'Giải A', isPublic: true };
const ID = ANNOUNCEMENT_ID.toString();

describe('AnnouncementsService.pushAnnouncement', () => {
  it('gửi tới topic event_<id> kèm data để app mở đúng thông báo, rồi ghi SENT', async () => {
    const { service, announcements, push } =
      createAnnouncementsServiceWithMocks({
        current: VISIBLE_ANNOUNCEMENT,
        event: PUBLIC_EVENT,
      });
    await service.pushAnnouncement(ID);
    expect(push.sendToTopic).toHaveBeenCalledWith('event_5', {
      title: 'Lịch cân',
      body: 'Cân từ 7h',
      imageUrl: undefined,
      data: {
        type: 'ANNOUNCEMENT',
        event_id: '5',
        announcement_id: ID,
        announcement_type: 'SCHEDULE',
      },
    });
    expect(announcements.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: ID }),
      expect.objectContaining({ pushStatus: 'SENT' }),
    );
  });

  it('FCM lỗi → không ném, ghi FAILED để BTC gửi lại', async () => {
    const { service, announcements } = createAnnouncementsServiceWithMocks({
      current: VISIBLE_ANNOUNCEMENT,
      event: PUBLIC_EVENT,
      pushFails: true,
    });
    await service.pushAnnouncement(ID);
    expect(announcements.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: ID }),
      expect.objectContaining({ pushStatus: 'FAILED' }),
    );
  });

  it('đã SENT → 409 ANNOUNCEMENT_ALREADY_PUSHED, không gửi lần hai', async () => {
    const { service, push } = createAnnouncementsServiceWithMocks({
      current: { ...VISIBLE_ANNOUNCEMENT, pushStatus: 'SENT' },
      event: PUBLIC_EVENT,
    });
    await expect(service.pushAnnouncement(ID)).rejects.toThrow(
      new ConflictException('ANNOUNCEMENT_ALREADY_PUSHED'),
    );
    expect(push.sendToTopic).not.toHaveBeenCalled();
  });

  it('thông báo đang ẩn hoặc giải đang ẩn → 409 PUSH_REQUIRES_PUBLIC', async () => {
    const hidden = createAnnouncementsServiceWithMocks({
      current: { ...VISIBLE_ANNOUNCEMENT, isVisible: false },
      event: PUBLIC_EVENT,
    });
    await expect(hidden.service.pushAnnouncement(ID)).rejects.toThrow(
      new ConflictException('PUSH_REQUIRES_PUBLIC'),
    );
    const hiddenEvent = createAnnouncementsServiceWithMocks({
      current: VISIBLE_ANNOUNCEMENT,
      event: { ...PUBLIC_EVENT, isPublic: false },
    });
    await expect(hiddenEvent.service.pushAnnouncement(ID)).rejects.toThrow(
      new ConflictException('PUSH_REQUIRES_PUBLIC'),
    );
    expect(hiddenEvent.push.sendToTopic).not.toHaveBeenCalled();
  });
});

describe('AnnouncementsService: gắn VĐV, trận', () => {
  it('gửi đẩy kèm athlete_id, match_id khi có gắn', async () => {
    const { service, push } = createAnnouncementsServiceWithMocks({
      current: { ...VISIBLE_ANNOUNCEMENT, athleteId: 12, matchId: 351 },
      event: PUBLIC_EVENT,
    });
    await service.pushAnnouncement(ID);
    expect(push.sendToTopic).toHaveBeenCalledWith(
      'event_5',
      expect.objectContaining({
        data: expect.objectContaining({ athlete_id: '12', match_id: '351' }),
      }),
    );
  });

  it('đổi trận thì kiểm trận thuộc giải của thông báo; gửi lại trận cũ thì không kiểm', async () => {
    const { service, links } = createAnnouncementsServiceWithMocks({
      current: { ...VISIBLE_ANNOUNCEMENT, matchId: 351 },
      event: PUBLIC_EVENT,
    });
    await service.updateAnnouncement(ID, { title: 'Mới', matchId: 351 });
    expect(links.resolveMatchEvent).not.toHaveBeenCalled();
    await service.updateAnnouncement(ID, { matchId: 352 });
    expect(links.resolveMatchEvent).toHaveBeenCalledWith(352, 5);
  });
});

describe('shortenForPush', () => {
  it('gộp xuống dòng thành một dòng', () => {
    expect(shortenForPush('Dòng 1\n\nDòng   2 ')).toBe('Dòng 1 Dòng 2');
  });

  it('cắt nội dung dài, đúng giới hạn và có dấu …', () => {
    const result = shortenForPush('a'.repeat(PUSH_BODY_MAX_LENGTH + 50));
    expect(result).toHaveLength(PUSH_BODY_MAX_LENGTH);
    expect(result.endsWith('…')).toBe(true);
  });
});
