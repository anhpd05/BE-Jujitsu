import { AGE_GROUPS, ALL_AGES_LABEL } from '../../common/constants';
import type { Category, CategoryGender } from './entities/category.entity';

// Số đứng cuối khi sắp xếp: hạng mục không có hạng cân hoặc không giới hạn tuổi nằm cuối nhóm của nó.
const SORT_LAST = Number.MAX_SAFE_INTEGER;

// Đổi giới tính thành thứ tự: nam trước, nữ sau, hỗn hợp (null) cuối.
function genderRank(gender: CategoryGender | null): number {
  if (gender === 'M') return 0;
  if (gender === 'F') return 1;
  return 2;
}

// Thứ tự theo tuổi: hạng mục không giới hạn tuổi (cả hai đầu null) cuối; còn lại theo tuổi tối thiểu (null tính 0).
function ageRank(ageMin: number | null, ageMax: number | null): number {
  if (ageMin === null && ageMax === null) return SORT_LAST;
  return ageMin ?? 0;
}

// Lấy số đầu tiên trong hạng cân làm khóa sắp xếp: "84", "+84", "84+" đều ra 84; không có số thì cuối.
// Hạng cân là chữ nên so theo chuỗi sẽ sai ("100" đứng trước "45"), phải so theo số.
export function weightSortKey(weightClass: string | null): number {
  if (weightClass === null) return SORT_LAST;
  const match = /\d+(?:\.\d+)?/.exec(weightClass);
  return match ? Number(match[0]) : SORT_LAST;
}

// So sánh 2 hạng mục (đã nạp kèm loại hình) để sắp trên CMS: thứ tự hiển thị của loại hình, giới tính, tuổi,
// hạng cân số, cuối cùng theo id cho ổn định. Dùng làm tham số của Array.sort.
export function compareCategories(a: Category, b: Category): number {
  return (
    a.discipline.displayOrder - b.discipline.displayOrder ||
    a.disciplineId - b.disciplineId ||
    genderRank(a.gender) - genderRank(b.gender) ||
    ageRank(a.ageMin, a.ageMax) - ageRank(b.ageMin, b.ageMax) ||
    weightSortKey(a.weightClass) - weightSortKey(b.weightClass) ||
    a.id - b.id
  );
}

// Nhãn nhóm tuổi hiện trên CMS: khớp đúng nhóm chuẩn (U14, U16, U18, O18) thì gọi bằng tên, không giới hạn thì
// "Mọi lứa", còn lại là khoảng tuổi như "12–15 tuổi".
export function formatAgeGroup(
  ageMin: number | null,
  ageMax: number | null,
): string {
  const preset = AGE_GROUPS.find(
    (group) => group.ageMin === ageMin && group.ageMax === ageMax,
  );
  if (preset) return preset.label;
  if (ageMin === null && ageMax === null) return ALL_AGES_LABEL;
  return `${ageMin ?? ''}–${ageMax ?? ''} tuổi`;
}
