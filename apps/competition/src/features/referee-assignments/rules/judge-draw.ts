import type {
  ICrewMatch,
  ICrewRules,
  IDrawCandidate,
  IDrawResult,
  SeatRole,
} from '../types/referee-assignments.types';
import { getMatchPenalty } from './crew-rules';

// Bốc thăm tại trận: chọn ba giám định (J1, J2, J3) cho MỘT trận. Chỉ tính, không ghi DB.
// Thứ tự ưu tiên (giống mma): ít người cùng đơn vị với VĐV > ít vi phạm luật ê-kíp > ít lần làm giám định nhất.
// Mọi cách xếp đồng hạng tốt nhất được chọn ngẫu nhiên đều; tỉ lệ của một người = số cách tốt nhất có người đó / tổng số cách.

// Ba ô giám định theo thứ tự.
const JUDGE_SEATS: SeatRole[] = ['J1', 'J2', 'J3'];
// Mọi hoán vị của ba người ngồi vào ba ô.
const PERMUTATIONS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

// Không đủ người để bốc: cần ít nhất 3 ứng viên.
export class DrawPoolTooSmallError extends Error {
  constructor(readonly available: number) {
    super(`Sàn chỉ còn ${available} người bốc được, cần 3 giám định`);
  }
}

// Một cách xếp ba người vào ba ô cùng khóa chi phí.
interface IArrangement {
  judges: [number, number, number];
  cost: [number, number, number];
}

// So hai khóa chi phí theo thứ tự từ điển.
function compareCost(a: number[], b: number[]): number {
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

// Bốc ba giám định cho trận `targetIndex` của chuỗi. `refereeId` là trọng tài đài BTC đã chọn (tính vào ê-kíp; null nếu
// chưa chọn). `randomIndex(n)` trả số nguyên ngẫu nhiên trong [0, n): truyền vào để test cố định kết quả.
export function drawJudges(input: {
  sequence: ICrewMatch[];
  targetIndex: number;
  refereeId: number | null;
  candidates: IDrawCandidate[];
  athleteUnitIds: number[];
  rules: ICrewRules;
  randomIndex: (bound: number) => number;
}): IDrawResult {
  const { candidates, sequence, targetIndex } = input;
  if (candidates.length < 3) throw new DrawPoolTooSmallError(candidates.length);
  const unitSet = new Set(input.athleteUnitIds);
  const minLoad = Math.min(...candidates.map((item) => item.judgeLoad));
  const target = sequence[targetIndex];
  const work = sequence.slice();
  const arrangements: IArrangement[] = [];
  let bestCost: number[] | null = null;

  // Duyệt mọi bộ ba và mọi hoán vị; giữ các cách có khóa chi phí nhỏ nhất.
  for (let a = 0; a < candidates.length - 2; a += 1) {
    for (let b = a + 1; b < candidates.length - 1; b += 1) {
      for (let c = b + 1; c < candidates.length; c += 1) {
        const trio = [candidates[a], candidates[b], candidates[c]];
        const sameUnit = trio.filter(
          (item) =>
            !item.isNeutral && item.unitId !== null && unitSet.has(item.unitId),
        ).length;
        // Khóa đầu là số người cùng đơn vị: bộ nhiều hơn mức tốt nhất hiện có không bao giờ thắng.
        if (bestCost && sameUnit > bestCost[0]) continue;
        const loadExcess = trio.reduce(
          (sum, item) => sum + (item.judgeLoad - minLoad),
          0,
        );
        for (const order of PERMUTATIONS) {
          const judges: [number, number, number] = [
            trio[order[0]].refereeId,
            trio[order[1]].refereeId,
            trio[order[2]].refereeId,
          ];
          work[targetIndex] = {
            matchId: target.matchId,
            members: [
              ...judges.map((refereeId, position) => ({
                refereeId,
                seat: JUDGE_SEATS[position],
              })),
              ...(input.refereeId === null
                ? []
                : [{ refereeId: input.refereeId, seat: 'REF' as const }]),
            ],
          };
          const penalty = getMatchPenalty(work, targetIndex, input.rules);
          const cost = [sameUnit, penalty, loadExcess];
          if (!bestCost || compareCost(cost, bestCost) < 0) {
            bestCost = cost;
            arrangements.length = 0;
          }
          if (compareCost(cost, bestCost) === 0) {
            arrangements.push({ judges, cost: [sameUnit, penalty, loadExcess] });
          }
        }
      }
    }
  }

  // Chọn ngẫu nhiên đều trong các cách tốt nhất; tỉ lệ mỗi người = số cách có người đó / tổng số cách.
  const picked = arrangements[input.randomIndex(arrangements.length)];
  const chances = new Map<number, number>(
    candidates.map((item) => [item.refereeId, 0]),
  );
  for (const arrangement of arrangements) {
    for (const refereeId of arrangement.judges) {
      chances.set(refereeId, (chances.get(refereeId) ?? 0) + 1);
    }
  }
  for (const [refereeId, count] of chances) {
    chances.set(refereeId, count / arrangements.length);
  }
  return { judges: picked.judges, chances };
}
