import type { CategoryGender } from '../../categories/entities/category.entity';

// Một người nhận huy chương: id hồ sơ, tên, đơn vị (CLB), id đơn vị và năm sinh ('' khi chưa có ngày sinh).
export interface IMedalist {
  registrationId: number;
  name: string;
  unit: string;
  unitId: number;
  year: string;
}

// Bục trao giải của một hạng mục đã đấu xong: một vàng, một bạc, 1–2 đồng. null = BTC không trao ô đó.
export interface IPodium {
  categoryId: number;
  name: string;
  disciplineId: number;
  disciplineName: string;
  gender: CategoryGender | null;
  ageGroup: string;
  roundRobin: boolean;
  gold: IMedalist | null;
  silver: IMedalist | null;
  bronze: IMedalist[];
}

// Một dòng bảng tổng sắp theo CLB (chỉ CLB có huy chương).
export interface IMedalTallyRow {
  unitId: number;
  name: string;
  shortName: string;
  color: string;
  gold: number;
  silver: number;
  bronze: number;
  total: number;
}

// Kết quả chính thức của một giải.
export interface IEventResults {
  categoryCount: number;
  podiums: IPodium[];
  tally: IMedalTallyRow[];
  // Hạng mục đồng đội: chưa tính huy chương, trả kèm lý do để CMS vẫn hiện nội dung.
  unsupported: { name: string; why: string }[];
  // Hạng mục có trận thắng/thua WO, để BTC rà lại huy chương.
  walkovers: { categoryId: number; category: string; count: number }[];
}
