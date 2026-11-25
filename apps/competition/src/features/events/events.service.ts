import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, ILike, In, IsNull, Repository } from 'typeorm';
import type { IPage } from '../../common/types';
import { escapeLike, isUniqueViolation } from '../../common/utils';
import { Event } from './entities/event.entity';
import type {
  IEventChanges,
  IEventCreateInput,
  IEventListFilter,
  IEventWithCategoryCount,
} from './types/events.types';

// Một dòng đếm hạng mục theo giải: tên cột do TypeORM đặt theo bí danh trong countCategoriesByEventId.
interface ICategoryCountRow {
  event_id: number;
  category_count: string;
}

// Giải đấu do BTC quản lý, cùng phần công khai cho fan. Xóa là xóa mềm: find/findOne tự bỏ giải đã xóa; update() thì
// phải tự lọc deletedAt.
@Injectable()
export class EventsService {
  constructor(
    @InjectRepository(Event) private readonly events: Repository<Event>,
  ) {}

  // Trả một trang giải (bắt đầu muộn nhất trước, gồm cả giải đang ẩn), kèm số hạng mục; lọc theo tên, trạng thái, ẩn/hiện.
  async listEvents(
    filter: IEventListFilter,
  ): Promise<IPage<IEventWithCategoryCount>> {
    const where: FindOptionsWhere<Event> = {};
    if (filter.search) where.name = ILike(`%${escapeLike(filter.search)}%`);
    if (filter.status) where.status = filter.status;
    if (filter.isPublic !== undefined) where.isPublic = filter.isPublic;
    const [events, total] = await this.events.findAndCount({
      where,
      // Thêm id để thứ tự luôn cố định khi nhiều giải cùng giờ bắt đầu: lật trang không lặp hay sót dòng.
      order: { startTime: 'DESC', id: 'DESC' },
      skip: (filter.page - 1) * filter.limit,
      take: filter.limit,
    });
    return {
      items: await this.withCategoryCounts(events),
      total,
      page: filter.page,
      limit: filter.limit,
    };
  }

  // Trả một giải kèm số hạng mục, kể cả giải đang ẩn; không có thì 404 EVENT_NOT_FOUND.
  async getEvent(id: number): Promise<IEventWithCategoryCount> {
    const event = await this.events.findOneBy({ id });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    const [withCount] = await this.withCategoryCounts([event]);
    return withCount;
  }

  // Tạo giải, trả giải vừa tạo; mốc đóng đăng ký không sau mốc mở thì 400, tên trùng giải chưa xóa thì 409.
  async createEvent(
    input: IEventCreateInput,
  ): Promise<IEventWithCategoryCount> {
    assertRegistrationWindow(
      input.registrationOpenAt ?? null,
      input.registrationCloseAt ?? null,
    );
    const event = this.events.create({
      ...input,
      registrationOpenAt: input.registrationOpenAt ?? null,
      registrationCloseAt: input.registrationCloseAt ?? null,
      posterUrl: input.posterUrl ?? null,
    });
    try {
      await this.events.save(event);
    } catch (err) {
      // Không kiểm "tên có chưa" trước rồi mới ghi: 2 request cùng lúc sẽ cùng lọt. Để unique index chặn.
      throw toNameConflict(err);
    }
    return { event, categoryCount: 0 };
  }

  // Sửa giải chưa xóa, trả giải sau khi sửa; body rỗng thì 400, không có thì 404, mốc đăng ký sai thì 400, tên trùng thì 409.
  async updateEvent(
    id: number,
    changes: IEventChanges,
  ): Promise<IEventWithCategoryCount> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    const current = await this.events.findOneBy({ id });
    if (!current) throw new NotFoundException('EVENT_NOT_FOUND');
    // Kiểm theo giá trị sau khi sửa: chỉ gửi mốc đóng thì phải so với mốc mở đang có (và ngược lại).
    assertRegistrationWindow(
      changes.registrationOpenAt !== undefined
        ? changes.registrationOpenAt
        : current.registrationOpenAt,
      changes.registrationCloseAt !== undefined
        ? changes.registrationCloseAt
        : current.registrationCloseAt,
    );
    try {
      // update() không tự lọc dòng đã xóa: điều kiện deletedAt IsNull() đặt ngay trong câu UPDATE,
      // nên giải vừa bị xóa ở request khác cũng không bị sửa.
      const result = await this.events.update(
        { id, deletedAt: IsNull() },
        changes,
      );
      if (!result.affected) throw new NotFoundException('EVENT_NOT_FOUND');
    } catch (err) {
      throw toNameConflict(err);
    }
    return this.getEvent(id);
  }

  // Xóa mềm giải; không có thì 404, còn hạng mục chưa xóa thì 409 EVENT_HAS_CATEGORIES (xóa hạng mục trước).
  async deleteEvent(id: number): Promise<void> {
    const { categoryCount } = await this.getEvent(id);
    // Khóa ngoại RESTRICT chỉ chặn xóa cứng, không chặn xóa mềm nên phải đếm hạng mục ở đây.
    if (categoryCount > 0) throw new ConflictException('EVENT_HAS_CATEGORIES');
    await this.events.softDelete({ id });
  }

  // Trả giải đang hiện công khai (bắt đầu muộn nhất trước), kèm số hạng mục; cho trang của fan.
  async listPublicEvents(): Promise<IEventWithCategoryCount[]> {
    const events = await this.events.find({
      where: { isPublic: true },
      order: { startTime: 'DESC', id: 'DESC' },
    });
    return this.withCategoryCounts(events);
  }

  // Trả một giải đang hiện công khai; giải ẩn hoặc không có đều 404 (không lộ giải có tồn tại hay không).
  async getPublicEvent(id: number): Promise<IEventWithCategoryCount> {
    const event = await this.events.findOneBy({ id, isPublic: true });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    const [withCount] = await this.withCategoryCounts([event]);
    return withCount;
  }

  // Ghép số hạng mục chưa xóa vào từng giải bằng một câu đếm cho cả danh sách (không đếm lần lượt từng giải).
  private async withCategoryCounts(
    events: Event[],
  ): Promise<IEventWithCategoryCount[]> {
    if (events.length === 0) return [];
    // Đếm qua quan hệ Event.categories bằng tên thuộc tính; leftJoin để giải chưa có hạng mục vẫn hiện với số 0.
    const rows = await this.events
      .createQueryBuilder('event')
      .select('event.id', 'event_id')
      .addSelect('COUNT(category.id)', 'category_count')
      .leftJoin('event.categories', 'category')
      .where({ id: In(events.map((event) => event.id)) })
      .groupBy('event.id')
      .getRawMany<ICategoryCountRow>();
    // Postgres trả COUNT kiểu bigint dưới dạng chuỗi.
    const countByEventId = new Map(
      rows.map((row) => [row.event_id, Number(row.category_count)]),
    );
    return events.map((event) => ({
      event,
      categoryCount: countByEventId.get(event.id) ?? 0,
    }));
  }
}

// Kiểm mốc đóng đăng ký phải sau mốc mở khi có cả hai; sai thì 400 REGISTRATION_WINDOW_INVALID.
function assertRegistrationWindow(
  openAt: Date | null,
  closeAt: Date | null,
): void {
  if (openAt && closeAt && closeAt.getTime() <= openAt.getTime()) {
    throw new BadRequestException('REGISTRATION_WINDOW_INVALID');
  }
}

// Lỗi trùng tên giải thành 409 EVENT_NAME_EXISTS; lỗi khác (kể cả 404, 400 đã ném) giữ nguyên.
function toNameConflict(err: unknown): unknown {
  return isUniqueViolation(err)
    ? new ConflictException('EVENT_NAME_EXISTS')
    : err;
}
