// Hàm thuần dùng chung của trận: matches, brackets, schedules cùng gọi.

// Nhãn vòng KO theo số vòng còn lại tới chung kết (0 là chung kết); sớm hơn Vòng 1/8 thì gọi "Vòng r".
const KNOCKOUT_ROUND_LABELS = ['Chung kết', 'Bán kết', 'Tứ kết', 'Vòng 1/8'];

/** Nhãn vòng: KO đếm ngược từ chung kết ("Chung kết", "Bán kết", "Tứ kết", "Vòng 1/8", còn lại "Vòng r"); RR "Vòng r". */
export function formatRoundLabel(
  isKnockout: boolean,
  totalRounds: number,
  roundNumber: number,
): string {
  if (!isKnockout) return `Vòng ${roundNumber}`;
  return (
    KNOCKOUT_ROUND_LABELS[totalRounds - roundNumber] ?? `Vòng ${roundNumber}`
  );
}

/** Số phút từ 0 giờ của `HH:MM` hoặc `HH:MM:SS` (cột `time` của Postgres trả `HH:MM:SS`); giây bỏ qua. */
export function parseTimeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** Giờ bắt đầu dự kiến (phút từ 0 giờ) của trận ở vị trí `position` (từ 0) trong hàng chờ của sàn. */
export function getPlannedStartMinutes(
  slot: {
    startTime: string;
    delayMinutes: number;
    matchMinutes: number;
    restMinutes: number;
  },
  position: number,
): number {
  return (
    parseTimeToMinutes(slot.startTime) +
    slot.delayMinutes +
    position * (slot.matchMinutes + slot.restMinutes)
  );
}

/** `HH:MM` của số phút từ 0 giờ; qua nửa đêm thì quay về 00. */
export function formatMinutesAsTime(minutes: number): string {
  const hours = Math.floor(minutes / 60) % 24;
  return `${String(hours).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
