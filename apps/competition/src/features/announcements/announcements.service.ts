import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import { PushSender } from '@org/configuration/push.module';
import type { AnyBulkWriteOperation, Model } from 'mongoose';
import type { Repository } from 'typeorm';
import { PUSH_BODY_MAX_LENGTH, eventPushTopic } from '../../common/constants';
import { ContentLinksService } from '../content-links/content-links.service';
import { Event } from '../events/entities/event.entity';
import {
  Announcement,
  type AnnouncementRecord,
  type PushStatus,
} from './schemas/announcement.schema';
import type {
  IAnnouncementChanges,
  IAnnouncementCreateInput,
} from './types/announcements.types';

// Điều kiện "chưa xóa mềm" thêm vào mọi truy vấn: Mongoose không tự lọc như TypeORM.
const NOT_DELETED = { deletedAt: null };

// Thông báo của giải (Mongo competition_content_db): BTC soạn, sắp thứ tự, ẩn/hiện; fan đọc ở trang công khai và nhận
// thông báo đẩy (FCM topic của giải). Giải nằm ở Postgres nên kiểm giải tồn tại bằng Repository<Event>.
@Injectable()
export class AnnouncementsService {
  private readonly logger = new Logger(AnnouncementsService.name);

  constructor(
    @InjectModel(Announcement.name)
    private readonly announcements: Model<Announcement>,
    @InjectRepository(Event) private readonly events: Repository<Event>,
    private readonly push: PushSender,
    private readonly links: ContentLinksService,
  ) {}

  // Trả mọi thông báo của giải (cả thông báo ẩn) theo thứ tự hiển thị; giải không có thì 404 EVENT_NOT_FOUND.
  async listAnnouncements(eventId: number): Promise<AnnouncementRecord[]> {
    await this.findEventOrThrow(eventId);
    return this.findOrdered(eventId);
  }

  // Trả thông báo đang hiện của giải đang công khai cho fan; giải ẩn hoặc không có đều 404 (không lộ giải ẩn).
  async listPublicAnnouncements(
    eventId: number,
  ): Promise<AnnouncementRecord[]> {
    const event = await this.events.findOneBy({ id: eventId, isPublic: true });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    return this.announcements
      .find({ eventId, isVisible: true, ...NOT_DELETED })
      .sort({ displayOrder: 1, _id: 1 })
      .lean<AnnouncementRecord[]>();
  }

  // Tạo thông báo ở vị trí yêu cầu (không có thì cuối), rồi gửi thông báo đẩy nếu BTC chọn; trả thông báo sau khi lưu.
  // Không có nội dung chữ lẫn ảnh thì 400; muốn gửi đẩy mà thông báo ẩn hoặc giải ẩn thì 409, kiểm trước khi lưu.
  async createAnnouncement(
    eventId: number,
    input: IAnnouncementCreateInput,
  ): Promise<AnnouncementRecord> {
    const event = await this.findEventOrThrow(eventId);
    const body = input.body ?? '';
    const imageUrl = input.imageUrl ?? null;
    const isVisible = input.isVisible ?? true;
    assertHasContent(body, imageUrl);
    if (input.sendPush) assertCanPush(isVisible, event);
    await this.links.assertAthleteExists(input.athleteId);
    if (input.matchId != null)
      await this.links.resolveMatchEvent(input.matchId, eventId);

    const created = await this.announcements.create({
      eventId,
      type: input.type ?? 'GENERAL',
      title: input.title,
      body,
      imageUrl,
      athleteId: input.athleteId ?? null,
      matchId: input.matchId ?? null,
      isVisible,
      displayOrder: 0,
    });
    const id = created._id.toString();
    await this.placeAt(eventId, id, input.position);
    if (input.sendPush) await this.sendPush(await this.findOrThrow(id), event);
    return this.findOrThrow(id);
  }

  // Sửa các trường có gửi (gồm ẩn/hiện, vị trí); không gửi gì thì 400 EMPTY_UPDATE, không có thì 404. Không gửi đẩy lại.
  async updateAnnouncement(
    id: string,
    changes: IAnnouncementChanges,
  ): Promise<AnnouncementRecord> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    const current = await this.findOrThrow(id);
    const { position, ...fields } = changes;
    // Kiểm theo giá trị sau khi sửa: gỡ ảnh của thông báo chỉ có ảnh cũng phải bị chặn.
    assertHasContent(
      fields.body ?? current.body,
      fields.imageUrl !== undefined ? fields.imageUrl : current.imageUrl,
    );
    await this.links.assertAthleteExists(fields.athleteId);
    // Trận cũ có thể đã bị xóa do bốc thăm lại: gửi lại đúng trận đó thì không kiểm, để BTC vẫn sửa được nội dung.
    if (fields.matchId != null && fields.matchId !== current.matchId) {
      await this.links.resolveMatchEvent(fields.matchId, current.eventId);
    }
    if (Object.keys(fields).length > 0) {
      await this.announcements.updateOne({ _id: id, ...NOT_DELETED }, fields);
    }
    if (position !== undefined)
      await this.placeAt(current.eventId, id, position);
    return this.findOrThrow(id);
  }

  // Xóa mềm thông báo rồi đánh lại thứ tự các thông báo còn lại; không có thì 404.
  async deleteAnnouncement(id: string): Promise<void> {
    const current = await this.findOrThrow(id);
    await this.announcements.updateOne(
      { _id: id, ...NOT_DELETED },
      { deletedAt: new Date() },
    );
    await this.renumber(await this.findOrdered(current.eventId));
  }

  // Gửi thông báo đẩy cho thông báo chưa gửi được (lỗi lần trước hoặc lúc đăng chưa chọn gửi); trả thông báo sau khi gửi.
  // Đã gửi thành công thì 409 ANNOUNCEMENT_ALREADY_PUSHED; thông báo ẩn hoặc giải ẩn thì 409 PUSH_REQUIRES_PUBLIC.
  async pushAnnouncement(id: string): Promise<AnnouncementRecord> {
    const announcement = await this.findOrThrow(id);
    if (announcement.pushStatus === 'SENT') {
      throw new ConflictException('ANNOUNCEMENT_ALREADY_PUSHED');
    }
    const event = await this.findEventOrThrow(announcement.eventId);
    assertCanPush(announcement.isVisible, event);
    await this.sendPush(announcement, event);
    return this.findOrThrow(id);
  }

  // Gửi tới topic của giải và ghi kết quả (SENT/FAILED, giờ gửi). FCM lỗi thì không ném: thông báo đã lưu xong,
  // BTC thấy FAILED trên CMS rồi bấm gửi lại.
  private async sendPush(
    announcement: AnnouncementRecord,
    event: Event,
  ): Promise<void> {
    const id = announcement._id.toString();
    let pushStatus: PushStatus = 'SENT';
    try {
      await this.push.sendToTopic(eventPushTopic(event.id), {
        title: announcement.title,
        body: shortenForPush(announcement.body) || event.name,
        imageUrl: announcement.imageUrl?.startsWith('https://')
          ? announcement.imageUrl
          : undefined,
        data: {
          type: 'ANNOUNCEMENT',
          event_id: String(event.id),
          announcement_id: id,
          announcement_type: announcement.type,
          ...(announcement.athleteId != null && {
            athlete_id: String(announcement.athleteId),
          }),
          ...(announcement.matchId != null && {
            match_id: String(announcement.matchId),
          }),
        },
      });
    } catch (err) {
      pushStatus = 'FAILED';
      this.logger.error(
        `Gửi thông báo đẩy ${id} lỗi: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    await this.announcements.updateOne(
      { _id: id, ...NOT_DELETED },
      { pushStatus, pushedAt: new Date() },
    );
  }

  // Chuyển thông báo `id` tới vị trí (tính từ 1, vượt cuối thì về cuối; không có vị trí thì để cuối) rồi đánh lại thứ tự.
  private async placeAt(
    eventId: number,
    id: string,
    position: number | undefined,
  ): Promise<void> {
    const ordered = await this.findOrdered(eventId);
    const target = ordered.find((item) => item._id.toString() === id);
    if (!target) return;
    const others = ordered.filter((item) => item !== target);
    const index =
      position === undefined
        ? others.length
        : Math.min(Math.max(position - 1, 0), others.length);
    others.splice(index, 0, target);
    await this.renumber(others);
  }

  // Ghi displayOrder = 0..n-1 theo thứ tự của mảng trong một lần gọi Mongo; chỉ ghi dòng có thứ tự đổi.
  private async renumber(ordered: AnnouncementRecord[]): Promise<void> {
    const operations: AnyBulkWriteOperation<Announcement>[] = ordered
      .map((item, index) => ({ item, index }))
      .filter(({ item, index }) => item.displayOrder !== index)
      .map(({ item, index }) => ({
        updateOne: {
          filter: { _id: item._id, ...NOT_DELETED },
          update: { $set: { displayOrder: index } },
        },
      }));
    if (operations.length > 0) await this.announcements.bulkWrite(operations);
  }

  // Thông báo chưa xóa của giải theo thứ tự hiển thị (_id làm thứ tự phụ để ổn định khi trùng displayOrder).
  private findOrdered(eventId: number): Promise<AnnouncementRecord[]> {
    return this.announcements
      .find({ eventId, ...NOT_DELETED })
      .sort({ displayOrder: 1, _id: 1 })
      .lean<AnnouncementRecord[]>();
  }

  // Tìm thông báo chưa xóa; không có thì 404 ANNOUNCEMENT_NOT_FOUND.
  private async findOrThrow(id: string): Promise<AnnouncementRecord> {
    const announcement = await this.announcements
      .findOne({ _id: id, ...NOT_DELETED })
      .lean<AnnouncementRecord>();
    if (!announcement) throw new NotFoundException('ANNOUNCEMENT_NOT_FOUND');
    return announcement;
  }

  // Tìm giải chưa xóa (kể cả giải ẩn); không có thì 404 EVENT_NOT_FOUND.
  private async findEventOrThrow(eventId: number): Promise<Event> {
    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    return event;
  }
}

// Thông báo phải có nội dung chữ hoặc ảnh, không thì 400 ANNOUNCEMENT_EMPTY.
function assertHasContent(body: string, imageUrl: string | null): void {
  if (!body.trim() && !imageUrl) {
    throw new BadRequestException('ANNOUNCEMENT_EMPTY');
  }
}

// Chỉ gửi đẩy khi fan xem được: thông báo đang hiện và giải đang công khai; không thì 409 PUSH_REQUIRES_PUBLIC.
function assertCanPush(isVisible: boolean, event: Event): void {
  if (!isVisible || !event.isPublic) {
    throw new ConflictException('PUSH_REQUIRES_PUBLIC');
  }
}

// Rút gọn nội dung cho thông báo đẩy: gộp khoảng trắng, cắt ở PUSH_BODY_MAX_LENGTH ký tự kèm dấu "…".
export function shortenForPush(body: string): string {
  const oneLine = body.replace(/\s+/g, ' ').trim();
  return oneLine.length <= PUSH_BODY_MAX_LENGTH
    ? oneLine
    : `${oneLine.slice(0, PUSH_BODY_MAX_LENGTH - 1).trimEnd()}…`;
}
