#!/usr/bin/env bash
# Chạy cả ma trận: 2 kiểu lỗi × 2 đường × 2 chế độ × RUNS lần (mặc định 3) = 24 lượt, mỗi lượt khoảng 2–3 phút.
# Vòng ngoài là số lần chạy: nếu hết giờ giữa chừng thì vẫn có đủ trọn một lần cho cả 8 ô.
# Lượt đã xong (có .complete) được bỏ qua: chạy lại lệnh này để tiếp tục sau khi bị ngắt. Dừng ngay khi có lượt lỗi.
#   DRY_RUN=1 ./run-matrix.sh   chỉ in danh sách lượt.
# Dùng chung biến môi trường với run.sh (EVENT_ID, DAY, VENUE_KEY_FILE, COMPOSE_PROJECT, …).
set -Eeuo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_ROOT="${OUT_ROOT:-$DIR/results}"
RUNS="${RUNS:-3}"

for run in $(seq 1 "$RUNS"); do
  for fault in stop pause; do
    for path in http s1; do
      for mode in before after; do
        name="${fault}-${path}-${mode}-r${run}"
        if [ -e "$OUT_ROOT/$name/.complete" ]; then echo "bỏ qua $name (đã xong)"; continue; fi
        if [ "${DRY_RUN:-0}" = 1 ]; then echo "sẽ chạy $name"; continue; fi
        echo "=== $name ==="
        "$DIR/run.sh" --fault "$fault" --path "$path" --mode "$mode" --run "$run" || { echo "LƯỢT $name LỖI: dừng ma trận" >&2; exit 1; }
      done
    done
  done
done
