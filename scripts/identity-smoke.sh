#!/usr/bin/env bash
# Kiểm nhanh toàn bộ API của identity đang chạy (mặc định http://localhost:3001/api).
#   npx nx serve identity   (cửa sổ khác, đợi "Application is running")
#   bash scripts/identity-smoke.sh
# Không in token, mật khẩu admin. Mỗi lần chạy để lại 1 user user<số giây>@gmail.com / 12345678 trong DB chung cho cả nhóm
# đăng nhập xem (quy ước dữ liệu test: rules/ha-tang-docker.md). Tài khoản admin lấy từ SEED_SUPER_ADMIN_* trong apps/identity/.env.
set -euo pipefail

IDENTITY_API_URL="${IDENTITY_URL:-http://localhost:3001/api}"
ENV_FILE="${ENV_FILE:-apps/identity/.env}"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

PASSED_CHECKS=0
TOTAL_CHECKS=0
HTTP_STATUS=""

# call_api METHOD PATH [BODY_JSON] [curl args...] → HTTP_STATUS; body ở $WORK_DIR/body, header ở $WORK_DIR/headers
call_api() {
  local method="$1" path="$2" body="${3:-}"
  shift 3 || shift $#
  local curl_args=(-s -o "$WORK_DIR/body" -D "$WORK_DIR/headers" -w '%{http_code}' -X "$method" "$IDENTITY_API_URL$path")
  if [[ -n "$body" ]]; then curl_args+=(-H 'Content-Type: application/json' --data-binary "$body"); fi
  HTTP_STATUS="$(curl "${curl_args[@]}" "$@")"
}

# record_check "tên bước" 1|0 → in ok/FAIL và cộng điểm
record_check() {
  local check_name="$1" passed="$2"
  TOTAL_CHECKS=$((TOTAL_CHECKS + 1))
  if [[ "$passed" == "1" ]]; then
    PASSED_CHECKS=$((PASSED_CHECKS + 1))
    echo "  ok   $check_name"
  else
    echo "  FAIL $check_name (HTTP $HTTP_STATUS)"
  fi
}

check_status() { record_check "$1" "$([[ "$HTTP_STATUS" == "$2" ]] && echo 1 || echo 0)"; }

# body_field FIELD → giá trị trường trong body của lần gọi cuối (rỗng nếu không có)
body_field() { node -e "const body=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')||'{}');const value=body[process.argv[2]];process.stdout.write(value===undefined||value===null?'':String(value))" "$WORK_DIR/body" "$1"; }
response_header() { grep -i "^$1:" "$WORK_DIR/headers" | head -1 | cut -d' ' -f2- | tr -d '\r' || true; }

# json_from_env '{"email":"$SMOKE_EMAIL"}' → thay "$TÊN" bằng biến môi trường. Mật khẩu không nằm trên dòng lệnh, không bị in ra.
json_from_env() { node -e "process.stdout.write(JSON.stringify(JSON.parse(process.argv[1], (key, value) => typeof value === 'string' && value.startsWith('\$') ? process.env[value.slice(1)] : value)))" "$1"; }

# Đọc 1 biến từ .env (không source cả file, không eval: ký tự $ ` trong mật khẩu không bị bash chạy).
read_env_file_value() { node -e "const line=require('fs').readFileSync(process.argv[1],'utf8').split(/\r?\n/).find(row=>row.startsWith(process.argv[2]+'='));process.stdout.write(line?line.slice(process.argv[2].length+1).replace(/^([\"'])(.*)\1$/,'\$2'):'')" "$ENV_FILE" "$1"; }

# Quy ước dữ liệu test của nhóm: userN@gmail.com / 12345678; N là số giây để mỗi lần chạy ra email mới.
export SMOKE_EMAIL="user$(date +%s)@gmail.com"
export SMOKE_PASSWORD="12345678"
export SMOKE_EMAIL_UPPERCASE="${SMOKE_EMAIL^^}"
export WRONG_PASSWORD="wrong-$SMOKE_PASSWORD"
export SEED_SUPER_ADMIN_EMAIL="$(read_env_file_value SEED_SUPER_ADMIN_EMAIL)"
export SEED_SUPER_ADMIN_PASSWORD="$(read_env_file_value SEED_SUPER_ADMIN_PASSWORD)"

echo "Identity smoke: $IDENTITY_API_URL"

call_api GET /health
check_status "GET /health 200 (không cần token)" 200

call_api GET /.well-known/jwks.json
record_check "JWKS có kid, không lộ khóa bí mật" "$([[ "$HTTP_STATUS" == 200 ]] && grep -q '"kid"' "$WORK_DIR/body" && ! grep -q '"d":' "$WORK_DIR/body" && echo 1 || echo 0)"

call_api POST /auth/register "$(json_from_env '{"email":"$SMOKE_EMAIL","password":"$SMOKE_PASSWORD","full_name":"Smoke Test"}')"
check_status "register 201" 201

call_api POST /auth/register "$(json_from_env '{"email":"$SMOKE_EMAIL_UPPERCASE","password":"$SMOKE_PASSWORD","full_name":"Smoke Test"}')"
record_check "register lại email viết hoa → 409 EMAIL_EXISTS" "$([[ "$HTTP_STATUS" == 409 && "$(body_field message)" == EMAIL_EXISTS ]] && echo 1 || echo 0)"

call_api POST /auth/register "$(json_from_env '{"email":"$SMOKE_EMAIL","password":"$SMOKE_PASSWORD","full_name":"Smoke","status":"LOCKED"}')"
check_status "register có trường lạ → 400" 400

LOGIN_BODY="$(json_from_env '{"email":"$SMOKE_EMAIL","password":"$SMOKE_PASSWORD"}')"
call_api POST /auth/login "$LOGIN_BODY"
USER_ACCESS_TOKEN="$(body_field access_token)"
USER_REFRESH_TOKEN_GEN0="$(body_field refresh_token)"
record_check "login 200 + Cache-Control: no-store" "$([[ "$HTTP_STATUS" == 200 && "$(response_header Cache-Control)" == no-store && -n "$USER_ACCESS_TOKEN" ]] && echo 1 || echo 0)"

call_api POST /auth/refresh "$(REFRESH_TOKEN="$USER_REFRESH_TOKEN_GEN0" json_from_env '{"refresh_token":"$REFRESH_TOKEN"}')"
USER_REFRESH_TOKEN_GEN1="$(body_field refresh_token)"
USER_ACCESS_TOKEN="$(body_field access_token)"
record_check "refresh 200, token đổi sang token mới" "$([[ "$HTTP_STATUS" == 200 && -n "$USER_REFRESH_TOKEN_GEN1" && "$USER_REFRESH_TOKEN_GEN1" != "$USER_REFRESH_TOKEN_GEN0" ]] && echo 1 || echo 0)"

call_api POST /auth/refresh "$(REFRESH_TOKEN="$USER_REFRESH_TOKEN_GEN0" json_from_env '{"refresh_token":"$REFRESH_TOKEN"}')"
record_check "refresh lại token cũ trong 15 giây → nhận đúng token mới (ân hạn)" "$([[ "$HTTP_STATUS" == 200 && "$(body_field refresh_token)" == "$USER_REFRESH_TOKEN_GEN1" ]] && echo 1 || echo 0)"

call_api GET /me "" -H "Authorization: Bearer $USER_ACCESS_TOKEN"
record_check "GET /me 200" "$([[ "$HTTP_STATUS" == 200 && "$(body_field email)" == "$SMOKE_EMAIL" ]] && echo 1 || echo 0)"

call_api PATCH /me '{"full_name":"Smoke Updated"}' -H "Authorization: Bearer $USER_ACCESS_TOKEN"
record_check "PATCH /me 200, trả tên mới (cache đã xóa)" "$([[ "$HTTP_STATUS" == 200 && "$(body_field full_name)" == "Smoke Updated" ]] && echo 1 || echo 0)"

call_api PATCH /me '{"status":"LOCKED"}' -H "Authorization: Bearer $USER_ACCESS_TOKEN"
check_status "PATCH /me {status} → 400" 400
call_api PATCH /me '{}' -H "Authorization: Bearer $USER_ACCESS_TOKEN"
check_status "PATCH /me {} → 400" 400
call_api PATCH /me '{"full_name":null}' -H "Authorization: Bearer $USER_ACCESS_TOKEN"
check_status "PATCH /me {full_name:null} → 400" 400
call_api GET /me
check_status "GET /me không token → 401" 401

call_api POST /admin/auth/logout "" -H "Authorization: Bearer $USER_ACCESS_TOKEN"
check_status "token fan gọi /admin/auth/logout → 403" 403

call_api POST /auth/logout "" -H "Authorization: Bearer $USER_ACCESS_TOKEN"
check_status "logout 204" 204
call_api POST /auth/refresh "$(REFRESH_TOKEN="$USER_REFRESH_TOKEN_GEN1" json_from_env '{"refresh_token":"$REFRESH_TOKEN"}')"
check_status "refresh sau logout → 401" 401

# Admin: refresh token trong cookie, body không có refresh_token.
call_api POST /admin/auth/login "$(json_from_env '{"email":"$SEED_SUPER_ADMIN_EMAIL","password":"$SEED_SUPER_ADMIN_PASSWORD"}')"
ADMIN_ACCESS_TOKEN="$(body_field access_token)"
SET_COOKIE_HEADER="$(response_header Set-Cookie)"
ADMIN_REFRESH_TOKEN="$(sed -n 's/^vijj_admin_rt=\([^;]*\).*/\1/p' <<<"$SET_COOKIE_HEADER")"
record_check "admin login 200, body không có refresh_token" "$([[ "$HTTP_STATUS" == 200 && -n "$ADMIN_ACCESS_TOKEN" && -z "$(body_field refresh_token)" ]] && echo 1 || echo 0)"
record_check "cookie có HttpOnly; Secure; SameSite=Strict; Path=/api/identity/admin/auth" "$(grep -q 'HttpOnly' <<<"$SET_COOKIE_HEADER" && grep -q 'Secure' <<<"$SET_COOKIE_HEADER" && grep -q 'SameSite=Strict' <<<"$SET_COOKIE_HEADER" && grep -q 'Path=/api/identity/admin/auth' <<<"$SET_COOKIE_HEADER" && echo 1 || echo 0)"

# Gọi thẳng identity nên Path cookie không khớp; gửi cookie bằng header như gateway sẽ chuyển tiếp.
call_api POST /admin/auth/refresh "" -H "Cookie: vijj_admin_rt=$ADMIN_REFRESH_TOKEN"
record_check "admin refresh bằng cookie 200" "$([[ "$HTTP_STATUS" == 200 && -n "$(body_field access_token)" ]] && echo 1 || echo 0)"
ADMIN_ACCESS_TOKEN="$(body_field access_token)"
call_api POST /admin/auth/refresh ""
check_status "admin refresh không cookie → 401" 401

call_api GET /admin/me "" -H "Authorization: Bearer $ADMIN_ACCESS_TOKEN"
record_check "GET /admin/me 200, có role + permissions" "$([[ "$HTTP_STATUS" == 200 && "$(body_field role)" == SUPER_ADMIN ]] && grep -q '"permissions"' "$WORK_DIR/body" && echo 1 || echo 0)"

# Chặn dò mật khẩu: làm cuối vì khóa tài khoản smoke 10 phút.
WRONG_LOGIN_BODY="$(json_from_env '{"email":"$SMOKE_EMAIL","password":"$WRONG_PASSWORD"}')"
WRONG_LOGIN_STATUSES=""
for _ in 1 2 3 4 5; do
  call_api POST /auth/login "$WRONG_LOGIN_BODY"
  WRONG_LOGIN_STATUSES="$WRONG_LOGIN_STATUSES$HTTP_STATUS "
done
RETRY_AFTER_SECONDS="$(response_header Retry-After)"
record_check "5 lần sai: 401×4 rồi 429, Retry-After 590–600" "$([[ "$WRONG_LOGIN_STATUSES" == "401 401 401 401 429 " && "$RETRY_AFTER_SECONDS" -ge 590 && "$RETRY_AFTER_SECONDS" -le 600 ]] && echo 1 || echo 0)"
call_api POST /auth/login "$LOGIN_BODY"
check_status "lần 6 đúng mật khẩu vẫn 429" 429

echo "OK $PASSED_CHECKS/$TOTAL_CHECKS"
[[ "$PASSED_CHECKS" == "$TOTAL_CHECKS" ]]
