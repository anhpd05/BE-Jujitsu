import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, IsNull, Not, Repository } from 'typeorm';
import { escapeLike, isUniqueViolation } from '../../common/utils';
import { Discipline } from '../disciplines/entities/discipline.entity';
import { Event } from '../events/entities/event.entity';
import { compareCategories } from './category-order';
import type { BulkCreateCategoriesDto } from './dto/bulk-create-categories.dto';
import { Category } from './entities/category.entity';
import type {
  IBulkCreateFailure,
  IBulkCreateResult,
  ICategoryChanges,
} from './types/categories.types';

// Mã lỗi khi tên hạng mục trùng hạng mục khác của giải (409 ở update, nằm trong `failed` ở tạo hàng loạt).
const CATEGORY_NAME_EXISTS = 'CATEGORY_NAME_EXISTS';

// Hạng mục (nội dung thi đấu) của giải do BTC quản lý, cùng phần công khai cho fan. Xóa là xóa mềm: find/findOne tự bỏ
// hạng mục đã xóa; update() thì phải tự lọc deletedAt.
@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    @InjectRepository(Event) private readonly events: Repository<Event>,
    @InjectRepository(Discipline)
    private readonly disciplines: Repository<Discipline>,
  ) {}

  // Trả mọi hạng mục của giải (kể cả giải ẩn) đã sắp: loại hình, giới tính, tuổi, hạng cân; giải không có thì 404.
  async listCategories(eventId: number): Promise<Category[]> {
    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    return this.findSortedCategories(eventId);
  }

  // Như listCategories nhưng chỉ cho giải đang hiện công khai; giải ẩn hoặc không có đều 404 (không lộ giải ẩn).
  async listPublicCategories(eventId: number): Promise<Category[]> {
    const event = await this.events.findOneBy({
      id: eventId,
      isPublic: true,
    });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    return this.findSortedCategories(eventId);
  }

  // Trả một hạng mục kèm loại hình; không có thì 404 CATEGORY_NOT_FOUND.
  async getCategory(id: number): Promise<Category> {
    const category = await this.categories.findOne({
      where: { id },
      relations: { discipline: true },
    });
    if (!category) throw new NotFoundException('CATEGORY_NOT_FOUND');
    return category;
  }

  // Tạo nhiều hạng mục một lần cho giải: dòng trùng tên (với hạng mục có sẵn hoặc dòng trước trong lô) bị bỏ vào
  // `failed`, các dòng khác vẫn tạo. Giải hoặc loại hình không có thì 404, loại hình đang tắt hoặc tuổi sai thì 400.
  async createCategories(
    eventId: number,
    input: BulkCreateCategoriesDto,
  ): Promise<IBulkCreateResult> {
    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('EVENT_NOT_FOUND');
    await this.assertDisciplineUsable(input.discipline_id);
    assertAgeRange(input.age_min ?? null, input.age_max ?? null);

    const takenNames = await this.findNamesInEvent(eventId);
    const failed: IBulkCreateFailure[] = [];
    let created = 0;
    for (const row of input.rows) {
      const failure: IBulkCreateFailure = {
        weightClass: row.weight_class ?? null,
        name: row.name,
        reason: CATEGORY_NAME_EXISTS,
      };
      if (takenNames.has(row.name.toLowerCase())) {
        failed.push(failure);
        continue;
      }
      try {
        await this.categories.save(
          this.categories.create({
            eventId,
            disciplineId: input.discipline_id,
            name: row.name,
            code: row.code ?? '',
            weightClass: row.weight_class ?? null,
            gender: input.gender ?? null,
            ageMin: input.age_min ?? null,
            ageMax: input.age_max ?? null,
            type: input.type ?? 'INDIVIDUAL',
            bracketType: input.bracket_type ?? 'SINGLE_ELIMINATION',
            maxParticipants: input.max_participants ?? null,
          }),
        );
        takenNames.add(row.name.toLowerCase());
        created += 1;
      } catch (err) {
        // 2 lô cùng lúc có thể cùng lọt qua bước kiểm tên ở trên: unique index chặn, dòng này vào `failed`.
        if (!isUniqueViolation(err)) throw err;
        failed.push(failure);
      }
    }
    return { created, failed };
  }

  // Sửa hạng mục chưa xóa, trả hạng mục sau khi sửa. Body rỗng, tuổi tối thiểu lớn hơn tối đa, loại hình đang tắt thì 400;
  // không có thì 404; tên trùng hạng mục khác của giải, hoặc đổi loại hình khi đã khóa danh sách thì 409.
  async updateCategory(
    id: number,
    changes: ICategoryChanges,
  ): Promise<Category> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    const current = await this.getCategory(id);
    if (
      changes.disciplineId !== undefined &&
      changes.disciplineId !== current.disciplineId
    ) {
      // Loại hình quyết định cách thi đấu và bốc thăm: đã khóa danh sách thì không đổi nữa.
      if (current.isLocked) throw new ConflictException('CATEGORY_LOCKED');
      await this.assertDisciplineUsable(changes.disciplineId);
    }
    // Kiểm theo giá trị sau khi sửa: chỉ gửi tuổi tối đa thì phải so với tuổi tối thiểu đang có (và ngược lại).
    assertAgeRange(
      changes.ageMin !== undefined ? changes.ageMin : current.ageMin,
      changes.ageMax !== undefined ? changes.ageMax : current.ageMax,
    );
    if (changes.name !== undefined) {
      await this.assertNameFree(current.eventId, changes.name, id);
    }
    try {
      // update() không tự lọc dòng đã xóa: điều kiện deletedAt IsNull() đặt ngay trong câu UPDATE.
      const result = await this.categories.update(
        { id, deletedAt: IsNull() },
        changes,
      );
      if (!result.affected) throw new NotFoundException('CATEGORY_NOT_FOUND');
    } catch (err) {
      if (isUniqueViolation(err))
        throw new ConflictException(CATEGORY_NAME_EXISTS);
      throw err;
    }
    return this.getCategory(id);
  }

  // Xóa mềm hạng mục; không có thì 404. (Khi có đăng ký, sơ đồ trỏ tới hạng mục thì sẽ chặn với 409.)
  async deleteCategory(id: number): Promise<void> {
    const result = await this.categories.softDelete({ id });
    if (!result.affected) throw new NotFoundException('CATEGORY_NOT_FOUND');
  }

  // Khóa hoặc mở khóa danh sách hạng mục (gọi lại với cùng giá trị không đổi gì), trả hạng mục; không có thì 404.
  async setLocked(id: number, isLocked: boolean): Promise<Category> {
    // update() không tự lọc dòng đã xóa: điều kiện deletedAt IsNull() đặt ngay trong câu UPDATE.
    const result = await this.categories.update(
      { id, deletedAt: IsNull() },
      { isLocked },
    );
    if (!result.affected) throw new NotFoundException('CATEGORY_NOT_FOUND');
    return this.getCategory(id);
  }

  // Đọc hạng mục của giải kèm loại hình rồi sắp theo compareCategories (hạng cân là chữ nên phải sắp ở đây, không ở SQL).
  private async findSortedCategories(eventId: number): Promise<Category[]> {
    const categories = await this.categories.find({
      where: { eventId },
      relations: { discipline: true },
    });
    return categories.sort(compareCategories);
  }

  // Trả tên (chữ thường) của hạng mục chưa xóa trong giải, để so trùng không phân biệt hoa thường.
  private async findNamesInEvent(eventId: number): Promise<Set<string>> {
    const rows = await this.categories.find({
      where: { eventId },
      select: { id: true, name: true },
    });
    return new Set(rows.map((row) => row.name.toLowerCase()));
  }

  // Báo 409 CATEGORY_NAME_EXISTS nếu giải đã có hạng mục khác (chưa xóa) trùng tên, không phân biệt hoa thường.
  private async assertNameFree(
    eventId: number,
    name: string,
    excludeId: number,
  ): Promise<void> {
    // ILike với chuỗi đã thoát ký tự đặc biệt = so bằng không phân biệt hoa thường.
    const duplicated = await this.categories.existsBy({
      eventId,
      name: ILike(escapeLike(name)),
      id: Not(excludeId),
    });
    if (duplicated) throw new ConflictException(CATEGORY_NAME_EXISTS);
  }

  // Kiểm loại hình có và đang bật: không có thì 404 DISCIPLINE_NOT_FOUND, đang tắt thì 400 DISCIPLINE_INACTIVE.
  private async assertDisciplineUsable(disciplineId: number): Promise<void> {
    const discipline = await this.disciplines.findOneBy({ id: disciplineId });
    if (!discipline) throw new NotFoundException('DISCIPLINE_NOT_FOUND');
    if (!discipline.isActive)
      throw new BadRequestException('DISCIPLINE_INACTIVE');
  }
}

// Kiểm tuổi tối thiểu không lớn hơn tuổi tối đa khi có cả hai; sai thì 400 AGE_RANGE_INVALID.
function assertAgeRange(ageMin: number | null, ageMax: number | null): void {
  if (ageMin !== null && ageMax !== null && ageMin > ageMax) {
    throw new BadRequestException('AGE_RANGE_INVALID');
  }
}
