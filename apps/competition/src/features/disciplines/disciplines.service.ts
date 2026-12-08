import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import {
  DEFAULT_ROUND_COUNT,
  DEFAULT_ROUND_SECONDS,
} from '../../common/constants';
import { isUniqueViolation } from '../../common/utils';
import type { CreateDisciplineDto } from './dto/create-discipline.dto';
import { Discipline } from './entities/discipline.entity';
import type {
  IDisciplineChanges,
  IDisciplineWithUsage,
} from './types/disciplines.types';

// Tên cột chứa số hạng mục đang dùng loại hình trong kết quả thô của findDisciplinesWithUsage.
const USED_BY_COLUMN = 'used_by';

// Một dòng kết quả thô: TypeORM đặt tên cột id của bí danh "discipline" là discipline_id.
interface IDisciplineUsageRow {
  discipline_id: number;
  [USED_BY_COLUMN]: string;
}

// Danh mục loại hình thi đấu do BTC quản lý. Xóa là xóa mềm: find/findOne tự bỏ loại hình đã xóa.
@Injectable()
export class DisciplinesService {
  constructor(
    @InjectRepository(Discipline)
    private readonly disciplines: Repository<Discipline>,
  ) {}

  // Trả loại hình chưa xóa theo thứ tự hiển thị (nhỏ trước), kèm số hạng mục dùng; isActive lọc theo bật/tắt.
  listDisciplines(isActive?: boolean): Promise<IDisciplineWithUsage[]> {
    return this.findDisciplinesWithUsage({ isActive });
  }

  // Trả một loại hình kèm số hạng mục dùng; không có thì 404 DISCIPLINE_NOT_FOUND.
  async getDiscipline(id: number): Promise<IDisciplineWithUsage> {
    const [found] = await this.findDisciplinesWithUsage({ id });
    if (!found) throw new NotFoundException('DISCIPLINE_NOT_FOUND');
    return found;
  }

  // Thêm loại hình, trả loại hình vừa tạo; mã trùng loại hình chưa xóa thì 409 DISCIPLINE_CODE_EXISTS.
  async createDiscipline(
    input: CreateDisciplineDto,
  ): Promise<IDisciplineWithUsage> {
    const discipline = this.disciplines.create({
      code: input.code,
      name: input.name,
      shortCode: input.short_code ?? '',
      description: input.description ?? '',
      displayOrder: input.display_order ?? 0,
      roundCount: input.round_count ?? DEFAULT_ROUND_COUNT,
      roundSeconds: input.round_seconds ?? DEFAULT_ROUND_SECONDS,
      isActive: input.is_active ?? true,
    });
    try {
      await this.disciplines.save(discipline);
    } catch (err) {
      // Không kiểm "mã có chưa" trước rồi mới ghi: 2 request cùng lúc sẽ cùng lọt. Để unique index chặn.
      throw toCodeConflict(err);
    }
    return { discipline, usedBy: 0 };
  }

  // Sửa loại hình chưa xóa, trả loại hình sau khi sửa; body rỗng thì 400, không có thì 404, mã trùng thì 409.
  async updateDiscipline(
    id: number,
    changes: IDisciplineChanges,
  ): Promise<IDisciplineWithUsage> {
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }
    try {
      // update() không tự lọc dòng đã xóa: điều kiện deletedAt IsNull() đặt ngay trong câu UPDATE.
      const result = await this.disciplines.update(
        { id, deletedAt: IsNull() },
        changes,
      );
      if (!result.affected) {
        throw new NotFoundException('DISCIPLINE_NOT_FOUND');
      }
    } catch (err) {
      throw toCodeConflict(err);
    }
    return this.getDiscipline(id);
  }

  // Xóa mềm loại hình; không có thì 404, còn hạng mục đang dùng thì 409 DISCIPLINE_IN_USE (nên tắt thay vì xóa).
  async deleteDiscipline(id: number): Promise<void> {
    const { usedBy } = await this.getDiscipline(id);
    if (usedBy > 0) throw new ConflictException('DISCIPLINE_IN_USE');
    await this.disciplines.softDelete({ id });
  }

  // Đọc loại hình chưa xóa (lọc theo id hoặc theo bật/tắt) kèm số hạng mục chưa xóa đang dùng, một câu SQL.
  // Đếm qua quan hệ Discipline.categories; leftJoin để loại hình chưa có hạng mục vẫn hiện với số 0.
  private async findDisciplinesWithUsage(filter: {
    id?: number;
    isActive?: boolean;
  }): Promise<IDisciplineWithUsage[]> {
    const query = this.disciplines
      .createQueryBuilder('discipline')
      .leftJoin('discipline.categories', 'category')
      .addSelect('COUNT(category.id)', USED_BY_COLUMN)
      // Nhóm theo khóa chính nên Postgres cho chọn mọi cột còn lại của disciplines.
      .groupBy('discipline.id')
      .orderBy('discipline.displayOrder', 'ASC')
      .addOrderBy('discipline.id', 'ASC');
    if (filter.id !== undefined) {
      query.andWhere('discipline.id = :id', { id: filter.id });
    }
    if (filter.isActive !== undefined) {
      query.andWhere('discipline.isActive = :isActive', {
        isActive: filter.isActive,
      });
    }
    const { entities, raw } =
      await query.getRawAndEntities<IDisciplineUsageRow>();
    // Postgres trả COUNT kiểu bigint dưới dạng chuỗi; ghép theo id loại hình, không dựa vào thứ tự dòng.
    const usedByDisciplineId = new Map(
      raw.map((row) => [row.discipline_id, Number(row[USED_BY_COLUMN])]),
    );
    return entities.map((discipline) => ({
      discipline,
      usedBy: usedByDisciplineId.get(discipline.id) ?? 0,
    }));
  }
}

// Lỗi trùng mã thành 409 DISCIPLINE_CODE_EXISTS; lỗi khác (kể cả 404, 400 đã ném) giữ nguyên.
function toCodeConflict(err: unknown): unknown {
  return isUniqueViolation(err)
    ? new ConflictException('DISCIPLINE_CODE_EXISTS')
    : err;
}
