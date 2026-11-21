#!/usr/bin/env bash
# SINH CẶP KHÓA KÝ JWT CHO IDENTITY (RS256)
#
#   ① kiểm keys/ đã bị git bỏ qua      ← chưa thì dừng: khóa bí mật không được lọt vào commit
#   ② không ghi đè khóa đang có         ← đổi khóa là việc có chủ đích (xoay kid), không xảy ra vì chạy nhầm
#   ③ openssl sinh khóa bí mật PKCS#8   ← identity dùng để KÝ thẻ
#   ④ tách khóa công khai SPKI          ← identity phát qua JWKS để service khác KIỂM thẻ
#
# Chạy từ thư mục BE-Jujitsu:  bash scripts/gen-jwt-keys.sh
set -euo pipefail

DIR="keys/identity"
PRIVATE="$DIR/jwt-private.pem"
PUBLIC="$DIR/jwt-public.pem"

if ! git check-ignore -q "$PRIVATE"; then
  echo "DỪNG: $PRIVATE chưa bị .gitignore bỏ qua. Thêm 'keys/' vào .gitignore trước." >&2
  exit 1
fi
if [ -e "$PRIVATE" ] || [ -e "$PUBLIC" ]; then
  echo "DỪNG: đã có khóa trong $DIR. Không ghi đè; muốn đổi khóa thì làm theo quy trình xoay kid." >&2
  exit 1
fi

mkdir -p "$DIR"
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$PRIVATE"
openssl pkey -in "$PRIVATE" -pubout -out "$PUBLIC"
chmod 600 "$PRIVATE" 2>/dev/null || true # ← Windows không có quyền kiểu Unix, bỏ qua lỗi
echo "Đã sinh $PRIVATE và $PUBLIC"
