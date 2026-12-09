// Trường được sửa trên bản chụp trọng tài của giải; chỉ chứa trường có giá trị vì TypeORM 1.x báo lỗi khi gặp undefined.
export interface IEventRefereeChanges {
  fullName?: string;
  level?: string;
  nationality?: string;
  // null = bỏ đơn vị (trọng tài không thuộc đơn vị nào).
  clubId?: number | null;
  isNeutral?: boolean;
  note?: string;
}

// Một hồ sơ BTC chọn thêm vào giải (đã đổi sang tên camelCase của service).
export interface IEventRefereePick {
  refereeId: number;
  isNeutral: boolean;
  note: string;
}

// Mã lỗi từng hồ sơ không thêm được vào giải.
export type EventRefereeAddError =
  | 'REFEREE_NOT_FOUND'
  | 'REFEREE_ALREADY_IN_EVENT';

// Kết quả thêm hàng loạt: hồ sơ nào thêm được, hồ sơ nào không và vì sao.
export interface IAddRefereesResult {
  added: { id: number; name: string }[];
  failed: { refereeId: number; name: string; error: EventRefereeAddError }[];
}
