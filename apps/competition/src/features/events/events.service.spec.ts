import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { Event } from './entities/event.entity';
import { EventsService } from './events.service';

const OPEN_AT = new Date('2027-01-10T01:00:00Z');
const CLOSE_AT = new Date('2027-03-10T16:00:00Z');

// Dựng EventsService với Repository giả. `current` là giải tìm thấy (null = không có); `categoryCount` là số hạng mục
// chưa xóa mà câu đếm trả về cho giải đó.
function createEventsServiceWithMocks(options: {
  current: Partial<Event> | null;
  categoryCount?: number;
}) {
  const countQuery = {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getRawMany: jest.fn(async () => [
      { event_id: 5, category_count: String(options.categoryCount ?? 0) },
    ]),
  };
  const events = {
    findOneBy: jest.fn(async () => options.current),
    update: jest.fn(async () => ({ affected: 1 })),
    softDelete: jest.fn(async () => ({ affected: 1 })),
    createQueryBuilder: jest.fn(() => countQuery),
  };
  const service = new EventsService(events as unknown as Repository<Event>);
  return { service, events };
}

describe('EventsService.updateEvent', () => {
  const currentEvent = {
    id: 5,
    registrationOpenAt: OPEN_AT,
    registrationCloseAt: null,
  };

  it('body rỗng → 400 EMPTY_UPDATE', async () => {
    const { service } = createEventsServiceWithMocks({ current: currentEvent });
    await expect(service.updateEvent(5, {})).rejects.toThrow(
      new BadRequestException('EMPTY_UPDATE'),
    );
  });

  it('chỉ gửi mốc đóng sớm hơn mốc mở đang có → 400 REGISTRATION_WINDOW_INVALID, không ghi DB', async () => {
    const { service, events } = createEventsServiceWithMocks({
      current: currentEvent,
    });
    await expect(
      service.updateEvent(5, {
        registrationCloseAt: new Date('2027-01-01T00:00:00Z'),
      }),
    ).rejects.toThrow(new BadRequestException('REGISTRATION_WINDOW_INVALID'));
    expect(events.update).not.toHaveBeenCalled();
  });

  it('mốc đóng bằng đúng mốc mở cũng sai (phải sau hẳn)', async () => {
    const { service } = createEventsServiceWithMocks({ current: currentEvent });
    await expect(
      service.updateEvent(5, { registrationCloseAt: OPEN_AT }),
    ).rejects.toThrow(new BadRequestException('REGISTRATION_WINDOW_INVALID'));
  });

  it('đặt mốc đóng sau mốc mở thì ghi, và null là xóa mốc (không bị kiểm)', async () => {
    const { service, events } = createEventsServiceWithMocks({
      current: currentEvent,
    });
    await service.updateEvent(5, { registrationCloseAt: CLOSE_AT });
    await service.updateEvent(5, { registrationOpenAt: null });
    expect(events.update).toHaveBeenCalledTimes(2);
  });

  it('giải không có → 404 EVENT_NOT_FOUND', async () => {
    const { service } = createEventsServiceWithMocks({ current: null });
    await expect(service.updateEvent(5, { name: 'Mới' })).rejects.toThrow(
      new NotFoundException('EVENT_NOT_FOUND'),
    );
  });
});

describe('EventsService.createEvent', () => {
  it('mốc đóng không sau mốc mở → 400 REGISTRATION_WINDOW_INVALID', async () => {
    const { service } = createEventsServiceWithMocks({ current: null });
    await expect(
      service.createEvent({
        name: 'Giải A',
        startTime: new Date('2027-04-01T01:00:00Z'),
        registrationOpenAt: CLOSE_AT,
        registrationCloseAt: OPEN_AT,
      }),
    ).rejects.toThrow(new BadRequestException('REGISTRATION_WINDOW_INVALID'));
  });
});

describe('EventsService.deleteEvent', () => {
  it('còn hạng mục chưa xóa → 409 EVENT_HAS_CATEGORIES, không xóa', async () => {
    const { service, events } = createEventsServiceWithMocks({
      current: { id: 5 },
      categoryCount: 3,
    });
    await expect(service.deleteEvent(5)).rejects.toThrow(
      new ConflictException('EVENT_HAS_CATEGORIES'),
    );
    expect(events.softDelete).not.toHaveBeenCalled();
  });

  it('không còn hạng mục thì xóa mềm', async () => {
    const { service, events } = createEventsServiceWithMocks({
      current: { id: 5 },
      categoryCount: 0,
    });
    await service.deleteEvent(5);
    expect(events.softDelete).toHaveBeenCalledWith({ id: 5 });
  });
});

describe('EventsService.getPublicEvent', () => {
  it('giải ẩn hoặc không có đều 404 (tìm theo is_public = true)', async () => {
    const { service, events } = createEventsServiceWithMocks({ current: null });
    await expect(service.getPublicEvent(5)).rejects.toThrow(
      new NotFoundException('EVENT_NOT_FOUND'),
    );
    expect(events.findOneBy).toHaveBeenCalledWith({ id: 5, isPublic: true });
  });
});
