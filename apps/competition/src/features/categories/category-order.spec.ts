import {
  compareCategories,
  formatAgeGroup,
  weightSortKey,
} from './category-order';
import type { Category } from './entities/category.entity';

// Dựng hạng mục giả chỉ có các trường mà compareCategories đọc. Mặc định: loại hình 1, nam, từ 18 tuổi, không chia cân.
// Dùng spread (không dùng ??) vì null là giá trị có nghĩa: gender null = hỗn hợp, ageMin null = không giới hạn.
function buildCategory(
  fields: {
    id: number;
    disciplineOrder?: number;
  } & Partial<
    Pick<
      Category,
      'disciplineId' | 'gender' | 'ageMin' | 'ageMax' | 'weightClass'
    >
  >,
): Category {
  const { disciplineOrder = 1, ...rest } = fields;
  return {
    disciplineId: 1,
    gender: 'M',
    ageMin: 18,
    ageMax: null,
    weightClass: null,
    ...rest,
    discipline: { displayOrder: disciplineOrder },
  } as Category;
}

describe('weightSortKey', () => {
  it('lấy số trong hạng cân, bỏ dấu +; so theo số chứ không theo chuỗi', () => {
    expect(weightSortKey('84')).toBe(84);
    expect(weightSortKey('+84')).toBe(84);
    expect(weightSortKey('62.5')).toBe(62.5);
    // "100" đứng sau "45" theo số, dù đứng trước theo chuỗi.
    expect(weightSortKey('45')).toBeLessThan(weightSortKey('100'));
  });

  it('không có hạng cân hoặc không có số thì xếp cuối', () => {
    expect(weightSortKey(null)).toBeGreaterThan(weightSortKey('999'));
    expect(weightSortKey('abc')).toBeGreaterThan(weightSortKey('999'));
  });
});

describe('compareCategories', () => {
  it('sắp theo thứ tự hiển thị của loại hình, rồi nam trước nữ trước hỗn hợp', () => {
    const fightingMale = buildCategory({
      id: 1,
      disciplineOrder: 2,
      disciplineId: 2,
    });
    const nogiFemale = buildCategory({
      id: 2,
      disciplineOrder: 1,
      gender: 'F',
    });
    const nogiMale = buildCategory({ id: 3, disciplineOrder: 1, gender: 'M' });
    const nogiMixed = buildCategory({
      id: 4,
      disciplineOrder: 1,
      gender: null,
    });
    const sorted = [fightingMale, nogiMixed, nogiFemale, nogiMale].sort(
      compareCategories,
    );
    expect(sorted.map((category) => category.id)).toEqual([3, 2, 4, 1]);
  });

  it('cùng nhóm thì tuổi tăng dần (không giới hạn tuổi cuối), rồi hạng cân tăng dần theo số', () => {
    const adult100 = buildCategory({ id: 1, ageMin: 18, weightClass: '100' });
    const adult45 = buildCategory({ id: 2, ageMin: 18, weightClass: '45' });
    const youth = buildCategory({
      id: 3,
      ageMin: 14,
      ageMax: 15,
      weightClass: '90',
    });
    const anyAge = buildCategory({
      id: 4,
      ageMin: null,
      ageMax: null,
      weightClass: '40',
    });
    const sorted = [adult100, anyAge, adult45, youth].sort(compareCategories);
    expect(sorted.map((category) => category.id)).toEqual([3, 2, 1, 4]);
  });

  it('khóa sắp xếp giống hệt thì theo id nhỏ trước', () => {
    const second = buildCategory({ id: 9 });
    const first = buildCategory({ id: 5 });
    expect([second, first].sort(compareCategories).map((c) => c.id)).toEqual([
      5, 9,
    ]);
  });
});

describe('formatAgeGroup', () => {
  it('khớp đúng nhóm chuẩn thì gọi bằng tên nhóm', () => {
    expect(formatAgeGroup(null, 13)).toBe('U14');
    expect(formatAgeGroup(14, 15)).toBe('U16');
    expect(formatAgeGroup(16, 17)).toBe('U18');
    expect(formatAgeGroup(18, null)).toBe('O18');
  });

  it('không giới hạn tuổi là "Mọi lứa", còn lại hiện khoảng tuổi', () => {
    expect(formatAgeGroup(null, null)).toBe('Mọi lứa');
    expect(formatAgeGroup(12, 15)).toBe('12–15 tuổi');
    expect(formatAgeGroup(20, null)).toBe('20– tuổi');
  });
});
