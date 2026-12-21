#!/usr/bin/env bash
# Gói bộ đo thành MỘT file bash tự giải nén để gửi cho người chạy trên VPS.
#   ./make-bundle.sh [file-đầu-ra]      mặc định ../../Docs/fault-k6-vps.sh
# Người nhận: bash fault-k6-vps.sh [thư-mục-đích]   (mặc định ~/fault-k6) rồi đọc RUNBOOK.md trong đó.
# Sửa script trong thư mục này thì chạy lại file này để bản gói không lệch.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="${1:-$DIR/../../Docs/fault-k6-vps.sh}"
EOFMARK='__FAULTK6_EOF__'
FILES=(run.sh run-matrix.sh http.js s1.js s1-probe.mjs lib/log.js VPS-RUNBOOK.md)

for f in "${FILES[@]}"; do
  ! grep -q "$EOFMARK" "$DIR/$f" || { echo "LỖI: $f chứa chuỗi $EOFMARK" >&2; exit 1; }
done

{
  cat <<'HEAD'
#!/usr/bin/env bash
# ViJJ: bộ đo lỗi competition bằng k6, đóng gói thành một file.
#
# Cách dùng (trên VPS):
#   bash fault-k6-vps.sh            # giải nén vào ~/fault-k6 (hoặc: bash fault-k6-vps.sh /đường/dẫn)
#   less ~/fault-k6/RUNBOOK.md      # làm theo hướng dẫn từng bước
#
# File này chỉ GIẢI NÉN các script, không chạy đo và không đụng tới container nào.
# Việc gây lỗi chỉ xảy ra khi bạn tự chạy ./run.sh hoặc ./run-matrix.sh theo RUNBOOK.md.
# Không chứa khóa hay mật khẩu nào.
set -euo pipefail
TARGET="${1:-$HOME/fault-k6}"
mkdir -p "$TARGET/lib"
HEAD
  for f in "${FILES[@]}"; do
    dest="$f"; [ "$f" = VPS-RUNBOOK.md ] && dest=RUNBOOK.md
    printf '\ncat > "$TARGET/%s" <<'"'"'%s'"'"'\n' "$dest" "$EOFMARK"
    cat "$DIR/$f"
    printf '%s\n' "$EOFMARK"
  done
  cat <<'TAIL'

chmod +x "$TARGET/run.sh" "$TARGET/run-matrix.sh"
echo
echo "Đã giải nén vào: $TARGET"
ls -R "$TARGET" | sed 's/^/  /'
echo
echo "Bước tiếp theo: đọc $TARGET/RUNBOOK.md (cần xin người gửi khóa venue và EVENT_ID)."
TAIL
} > "$OUT"
chmod +x "$OUT"
bash -n "$OUT"
echo "Đã ghi $OUT ($(wc -c < "$OUT") byte)"
