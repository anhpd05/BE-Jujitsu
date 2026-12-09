import type {
  CornerWeighState,
  IWeighDayStats,
  IWeighOutcome,
} from './types/weigh-in.types';

// Hàm thuần của cân võ sĩ: service gọi, test không cần DB.

/** Giới hạn cân (kg) của hạng cân dạng chữ: "60" → 60; "+94" (không giới hạn trên) hoặc không chia cân → null. */
export function parseWeightLimit(weightClass: string | null): number | null {
  if (weightClass === null || !/^\d+(\.\d+)?$/.test(weightClass)) return null;
  return Number(weightClass);
}

/**
 * Điều chốt cân làm với một trận chưa đấu, theo trạng thái hai góc. Góc chưa có người hoặc chưa cân thì giữ chờ; hai
 * góc rớt thì không có người thắng nên cũng giữ (BTC tự xử lý); một góc rớt thì góc kia thắng WO.
 */
export function decideWeighOutcome(
  red: CornerWeighState,
  blue: CornerWeighState,
): IWeighOutcome {
  if (red === 'TBD' || blue === 'TBD' || red === null || blue === null) {
    return { kind: 'HELD', winCorner: null };
  }
  if (red === 'FAIL' && blue === 'FAIL') {
    return { kind: 'NO_WINNER', winCorner: null };
  }
  if (red === 'FAIL') return { kind: 'WALKOVER', winCorner: 'BLUE' };
  if (blue === 'FAIL') return { kind: 'WALKOVER', winCorner: 'RED' };
  return { kind: 'OK', winCorner: null };
}

/** Một góc để tính số liệu: id hồ sơ (null = góc chưa có người) và dòng cân của hồ sơ trong ngày. */
export interface IStatsCorner {
  registrationId: number | null;
  status: 'PASS' | 'FAIL' | null;
  hasInput: boolean;
}

/** Số liệu một ngày từ mọi góc; hồ sơ xuất hiện ở nhiều góc chỉ tính một lần. */
export function computeWeighDayStats(corners: IStatsCorner[]): IWeighDayStats {
  const seen = new Set<number>();
  const counts = { weighed: 0, passed: 0, failed: 0, entered: 0 };
  let known = 0;
  for (const corner of corners) {
    if (corner.registrationId === null) continue;
    known += 1;
    if (seen.has(corner.registrationId)) continue;
    seen.add(corner.registrationId);
    if (corner.hasInput) counts.entered += 1;
    if (corner.status !== null) counts.weighed += 1;
    if (corner.status === 'PASS') counts.passed += 1;
    if (corner.status === 'FAIL') counts.failed += 1;
  }
  return {
    total: seen.size,
    corners: corners.length,
    tbd: corners.length - known,
    ...counts,
    pending: seen.size - counts.weighed,
  };
}
