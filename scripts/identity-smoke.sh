#!/usr/bin/env bash
# Kiểm nhanh toàn bộ API của identity đang chạy (mặc định http://localhost:3001/api).
#   npx nx serve identity   (cửa sổ khác, đợi "Application is running")
#   bash scripts/identity-smoke.sh
# Không in token, mật khẩu admin. Mỗi lần chạy để lại 2 user user<số>@gmail.com / 12345678 trong DB chung cho cả nhóm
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

# body_field FIELD → giá trị trường trong body của lần gọi cuối (rỗng nếu không có); FIELD có thể lồng: items.0.id
body_field() { node -e "const body=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')||'{}');const value=process.argv[2].split('.').reduce((node,key)=>node===undefined||node===null?undefined:node[key],body);process.stdout.write(value===undefined||value===null?'':String(value))" "$WORK_DIR/body" "$1"; }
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

# Admin quản lý fan (/admin/users): tạo, tìm, sửa, khóa, xóa mềm, khôi phục. Fan này để lại trong DB chung cho nhóm xem.
export MANAGED_EMAIL="${SMOKE_EMAIL%@gmail.com}1@gmail.com"
ADMIN_AUTH_HEADER="Authorization: Bearer $ADMIN_ACCESS_TOKEN"
MANAGED_CREATE_BODY="$(json_from_env '{"email":"$MANAGED_EMAIL","password":"$SMOKE_PASSWORD","full_name":"Admin Created"}')"
MANAGED_LOGIN_BODY="$(json_from_env '{"email":"$MANAGED_EMAIL","password":"$SMOKE_PASSWORD"}')"

call_api POST /admin/users "$MANAGED_CREATE_BODY" -H "$ADMIN_AUTH_HEADER"
MANAGED_USER_ID="$(body_field id)"
record_check "admin tạo fan 201, is_deleted=false, không có password_hash" "$([[ "$HTTP_STATUS" == 201 && -n "$MANAGED_USER_ID" && "$(body_field is_deleted)" == false ]] && ! grep -q password_hash "$WORK_DIR/body" && echo 1 || echo 0)"
call_api POST /admin/users "$MANAGED_CREATE_BODY" -H "$ADMIN_AUTH_HEADER"
record_check "admin tạo trùng email → 409 EMAIL_EXISTS" "$([[ "$HTTP_STATUS" == 409 && "$(body_field message)" == EMAIL_EXISTS ]] && echo 1 || echo 0)"

call_api GET "/admin/users?search=$MANAGED_EMAIL" "" -H "$ADMIN_AUTH_HEADER"
record_check "tìm theo email → total 1, đúng id" "$([[ "$HTTP_STATUS" == 200 && "$(body_field total)" == 1 && "$(body_field items.0.id)" == "$MANAGED_USER_ID" ]] && echo 1 || echo 0)"
call_api GET "/admin/users?page=1000000000000000000" "" -H "$ADMIN_AUTH_HEADER"
check_status "page quá lớn → 400 (không phải 500)" 400
call_api GET "/admin/users/$MANAGED_USER_ID" "" -H "$ADMIN_AUTH_HEADER"
record_check "xem chi tiết fan 200" "$([[ "$HTTP_STATUS" == 200 && "$(body_field email)" == "$MANAGED_EMAIL" ]] && echo 1 || echo 0)"

call_api PATCH "/admin/users/$MANAGED_USER_ID" '{"full_name":"Admin Updated"}' -H "$ADMIN_AUTH_HEADER"
record_check "admin sửa tên 200" "$([[ "$HTTP_STATUS" == 200 && "$(body_field full_name)" == "Admin Updated" ]] && echo 1 || echo 0)"
call_api PATCH "/admin/users/$MANAGED_USER_ID" '{}' -H "$ADMIN_AUTH_HEADER"
record_check "PATCH {} → 400 EMPTY_UPDATE" "$([[ "$HTTP_STATUS" == 400 && "$(body_field message)" == EMPTY_UPDATE ]] && echo 1 || echo 0)"

call_api POST /auth/login "$MANAGED_LOGIN_BODY"
MANAGED_REFRESH_TOKEN="$(body_field refresh_token)"
MANAGED_ACCESS_TOKEN="$(body_field access_token)"
check_status "fan do admin tạo đăng nhập được" 200
call_api PATCH "/admin/users/$MANAGED_USER_ID" '{"status":"LOCKED"}' -H "$ADMIN_AUTH_HEADER"
record_check "admin khóa fan 200" "$([[ "$HTTP_STATUS" == 200 && "$(body_field status)" == LOCKED ]] && echo 1 || echo 0)"
call_api POST /auth/login "$MANAGED_LOGIN_BODY"
check_status "fan bị khóa đăng nhập → 401" 401
call_api POST /auth/refresh "$(REFRESH_TOKEN="$MANAGED_REFRESH_TOKEN" json_from_env '{"refresh_token":"$REFRESH_TOKEN"}')"
check_status "fan bị khóa làm mới token → 401" 401
call_api GET /me "" -H "Authorization: Bearer $MANAGED_ACCESS_TOKEN"
check_status "fan bị khóa (token còn hạn) đọc /me → 404" 404
call_api PATCH /me '{"full_name":"Không được lưu"}' -H "Authorization: Bearer $MANAGED_ACCESS_TOKEN"
check_status "fan bị khóa (token còn hạn) sửa /me → 404" 404
call_api PATCH "/admin/users/$MANAGED_USER_ID" '{"status":"ACTIVE"}' -H "$ADMIN_AUTH_HEADER"
record_check "admin mở khóa fan 200" "$([[ "$HTTP_STATUS" == 200 && "$(body_field status)" == ACTIVE ]] && echo 1 || echo 0)"
call_api POST /auth/login "$MANAGED_LOGIN_BODY"
MANAGED_REFRESH_TOKEN="$(body_field refresh_token)"
MANAGED_ACCESS_TOKEN="$(body_field access_token)"
check_status "mở khóa xong đăng nhập lại được" 200
# Token fan đang đăng nhập (không phải token đã logout ở trên) gọi API admin.
call_api GET /admin/users "" -H "Authorization: Bearer $MANAGED_ACCESS_TOKEN"
check_status "token fan gọi GET /admin/users → 403" 403

call_api DELETE "/admin/users/$MANAGED_USER_ID" "" -H "$ADMIN_AUTH_HEADER"
check_status "admin xóa mềm fan 204" 204
call_api GET "/admin/users?search=$MANAGED_EMAIL" "" -H "$ADMIN_AUTH_HEADER"
record_check "danh sách mặc định không còn fan đã xóa" "$([[ "$HTTP_STATUS" == 200 && "$(body_field total)" == 0 ]] && echo 1 || echo 0)"
call_api GET "/admin/users?search=$MANAGED_EMAIL&include_deleted=true" "" -H "$ADMIN_AUTH_HEADER"
record_check "include_deleted=true thấy fan, is_deleted=true" "$([[ "$HTTP_STATUS" == 200 && "$(body_field total)" == 1 && "$(body_field items.0.is_deleted)" == true ]] && echo 1 || echo 0)"
call_api POST /admin/users "$MANAGED_CREATE_BODY" -H "$ADMIN_AUTH_HEADER"
record_check "tạo lại email của fan đã xóa → 409 EMAIL_EXISTS" "$([[ "$HTTP_STATUS" == 409 && "$(body_field message)" == EMAIL_EXISTS ]] && echo 1 || echo 0)"
call_api GET "/admin/users/$MANAGED_USER_ID" "" -H "$ADMIN_AUTH_HEADER"
record_check "xem chi tiết fan đã xóa 200, is_deleted=true, có deleted_at" "$([[ "$HTTP_STATUS" == 200 && "$(body_field is_deleted)" == true && -n "$(body_field deleted_at)" ]] && echo 1 || echo 0)"
call_api POST /auth/login "$MANAGED_LOGIN_BODY"
record_check "fan đã xóa đăng nhập → 401 INVALID_CREDENTIALS" "$([[ "$HTTP_STATUS" == 401 && "$(body_field message)" == INVALID_CREDENTIALS ]] && echo 1 || echo 0)"
call_api POST /auth/refresh "$(REFRESH_TOKEN="$MANAGED_REFRESH_TOKEN" json_from_env '{"refresh_token":"$REFRESH_TOKEN"}')"
check_status "fan đã xóa làm mới token → 401" 401
call_api DELETE "/admin/users/$MANAGED_USER_ID" "" -H "$ADMIN_AUTH_HEADER"
check_status "xóa lại fan đã xóa → 404" 404
call_api PATCH "/admin/users/$MANAGED_USER_ID" '{"full_name":"X"}' -H "$ADMIN_AUTH_HEADER"
check_status "sửa fan đã xóa → 404" 404

call_api PATCH /me '{"full_name":"Không được lưu"}' -H "Authorization: Bearer $MANAGED_ACCESS_TOKEN"
check_status "fan đã xóa không sửa được /me → 404" 404

call_api POST "/admin/users/$MANAGED_USER_ID/restore" "" -H "$ADMIN_AUTH_HEADER"
record_check "khôi phục fan: 200, is_deleted=false, tên không bị đổi qua /me" "$([[ "$HTTP_STATUS" == 200 && "$(body_field is_deleted)" == false && "$(body_field full_name)" == "Admin Updated" ]] && echo 1 || echo 0)"
call_api POST /auth/login "$MANAGED_LOGIN_BODY"
check_status "khôi phục xong đăng nhập lại được" 200
call_api DELETE /admin/users/us_khong_co "" -H "$ADMIN_AUTH_HEADER"
record_check "xóa fan không có → 404 USER_NOT_FOUND" "$([[ "$HTTP_STATUS" == 404 && "$(body_field message)" == USER_NOT_FOUND ]] && echo 1 || echo 0)"

# RBAC: danh mục quyền, role tùy biến, quyền phụ thuộc, tài khoản admin, chặn theo quyền. Dữ liệu để lại cho nhóm xem.
export RBAC_ROLE_CODE="SMOKE_$(date +%s)"
export RBAC_TEMP_ROLE_CODE="${RBAC_ROLE_CODE}_TMP"
export RBAC_ADMIN_EMAIL="${SMOKE_EMAIL%@gmail.com}2@gmail.com"
export RBAC_OTHER_EMAIL="${SMOKE_EMAIL%@gmail.com}3@gmail.com"
# perm_id CODE → id quyền CODE trong body của GET /admin/permissions vừa gọi; perm_requires CODE → số quyền nó cần.
perm_id() { node -e "const p=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).find(x=>x.code===process.argv[2]);process.stdout.write(p?String(p.id):'')" "$WORK_DIR/body" "$1"; }
perm_requires() { node -e "const p=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).find(x=>x.code===process.argv[2]);process.stdout.write(p?String(p.requires.length):'')" "$WORK_DIR/body" "$1"; }
# role_id CODE → id role CODE trong body của GET /admin/roles vừa gọi.
role_id() { node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).find(x=>x.code===process.argv[2]);process.stdout.write(r?String(r.id):'')" "$WORK_DIR/body" "$1"; }
has_code() { grep -q "\"code\":\"$1\"" "$WORK_DIR/body"; }

call_api GET /admin/me "" -H "$ADMIN_AUTH_HEADER"
ROOT_ADMIN_ID="$(body_field id)"
call_api GET /admin/permissions "" -H "$ADMIN_AUTH_HEADER"
P_LIST="$(perm_id USERS_LIST)"; P_DETAIL="$(perm_id USERS_DETAIL)"; P_UPDATE="$(perm_id USERS_UPDATE)"
record_check "GET /admin/permissions 200, USERS_UPDATE cần 2 quyền" "$([[ "$HTTP_STATUS" == 200 && -n "$P_LIST" && -n "$P_UPDATE" && "$(perm_requires USERS_UPDATE)" == 2 ]] && echo 1 || echo 0)"

call_api POST /admin/roles "$(json_from_env '{"code":"$RBAC_ROLE_CODE","name":"Smoke RBAC"}')" -H "$ADMIN_AUTH_HEADER"
RBAC_ROLE_ID="$(body_field id)"
record_check "SUPER_ADMIN tạo role 201, không phải role hệ thống, chưa có quyền" "$([[ "$HTTP_STATUS" == 201 && -n "$RBAC_ROLE_ID" && "$(body_field is_system)" == false && -z "$(body_field permission_ids.0)" ]] && echo 1 || echo 0)"
call_api POST /admin/roles "$(json_from_env '{"code":"$RBAC_ROLE_CODE","name":"Trùng"}')" -H "$ADMIN_AUTH_HEADER"
record_check "tạo trùng mã role → 409 ROLE_CODE_EXISTS" "$([[ "$HTTP_STATUS" == 409 && "$(body_field message)" == ROLE_CODE_EXISTS ]] && echo 1 || echo 0)"

call_api PUT "/admin/roles/$RBAC_ROLE_ID/permissions" "{\"permission_ids\":[$P_UPDATE]}" -H "$ADMIN_AUTH_HEADER"
record_check "gán USERS_UPDATE thiếu phụ thuộc → 400 PERMISSION_DEPENDENCY_MISSING" "$([[ "$HTTP_STATUS" == 400 && "$(body_field message)" == PERMISSION_DEPENDENCY_MISSING && "$(body_field missing.0.code)" == USERS_UPDATE ]] && echo 1 || echo 0)"
call_api PUT "/admin/roles/$RBAC_ROLE_ID/permissions" '{"permission_ids":[999999]}' -H "$ADMIN_AUTH_HEADER"
record_check "gán id quyền không có → 400 PERMISSION_NOT_FOUND" "$([[ "$HTTP_STATUS" == 400 && "$(body_field message)" == PERMISSION_NOT_FOUND ]] && echo 1 || echo 0)"
call_api PUT "/admin/roles/$RBAC_ROLE_ID/permissions" '{"permission_ids":[3000000000]}' -H "$ADMIN_AUTH_HEADER"
check_status "id quyền vượt kiểu integer → 400 (không phải 500)" 400
call_api PUT "/admin/roles/$RBAC_ROLE_ID/permissions" "{\"permission_ids\":[$P_LIST,$P_LIST]}" -H "$ADMIN_AUTH_HEADER"
check_status "id quyền trùng → 400" 400
call_api PUT "/admin/roles/$RBAC_ROLE_ID/permissions" "{\"permission_ids\":[\"$P_LIST\"]}" -H "$ADMIN_AUTH_HEADER"
check_status "id quyền dạng chuỗi → 400" 400
call_api PUT "/admin/roles/3000000000/permissions" '{"permission_ids":[]}' -H "$ADMIN_AUTH_HEADER"
check_status "id role vượt kiểu integer → 404 (không phải 500)" 404
call_api PUT "/admin/roles/$RBAC_ROLE_ID/permissions" "{\"permission_ids\":[$P_LIST,$P_DETAIL,$P_UPDATE]}" -H "$ADMIN_AUTH_HEADER"
record_check "gán đủ 3 quyền 200" "$([[ "$HTTP_STATUS" == 200 && -n "$(body_field permission_ids.2)" && -z "$(body_field permission_ids.3)" ]] && echo 1 || echo 0)"

call_api GET /admin/roles "" -H "$ADMIN_AUTH_HEADER"
SUPER_ROLE_ID="$(role_id SUPER_ADMIN)"; STAFF_ROLE_ID="$(role_id STAFF)"
record_check "GET /admin/roles 200, có role vừa tạo và SUPER_ADMIN" "$([[ "$HTTP_STATUS" == 200 && -n "$SUPER_ROLE_ID" && "$(role_id "$RBAC_ROLE_CODE")" == "$RBAC_ROLE_ID" ]] && echo 1 || echo 0)"
call_api PUT "/admin/roles/$SUPER_ROLE_ID/permissions" '{"permission_ids":[]}' -H "$ADMIN_AUTH_HEADER"
record_check "sửa quyền role SUPER_ADMIN → 403 ROLE_SYSTEM_LOCKED" "$([[ "$HTTP_STATUS" == 403 && "$(body_field message)" == ROLE_SYSTEM_LOCKED ]] && echo 1 || echo 0)"
call_api PATCH "/admin/roles/$SUPER_ROLE_ID" '{"name":"Đổi tên"}' -H "$ADMIN_AUTH_HEADER"
record_check "đổi tên role hệ thống → 403 ROLE_SYSTEM_LOCKED" "$([[ "$HTTP_STATUS" == 403 && "$(body_field message)" == ROLE_SYSTEM_LOCKED ]] && echo 1 || echo 0)"

call_api POST /admin/admins "$(json_from_env '{"email":"$RBAC_ADMIN_EMAIL","password":"$SMOKE_PASSWORD","full_name":"Smoke RBAC Admin","role_id":0}' | sed "s/\"role_id\":0/\"role_id\":$RBAC_ROLE_ID/")" -H "$ADMIN_AUTH_HEADER"
RBAC_ADMIN_ID="$(body_field id)"
record_check "SUPER_ADMIN tạo admin 201, role đúng, không có password_hash" "$([[ "$HTTP_STATUS" == 201 && -n "$RBAC_ADMIN_ID" && "$(body_field role.code)" == "$RBAC_ROLE_CODE" ]] && ! grep -q password_hash "$WORK_DIR/body" && echo 1 || echo 0)"
call_api POST /admin/admins "$(json_from_env '{"email":"$RBAC_ADMIN_EMAIL","password":"$SMOKE_PASSWORD","full_name":"Trùng","role_id":0}' | sed "s/\"role_id\":0/\"role_id\":$RBAC_ROLE_ID/")" -H "$ADMIN_AUTH_HEADER"
record_check "tạo admin trùng email → 409 EMAIL_EXISTS" "$([[ "$HTTP_STATUS" == 409 && "$(body_field message)" == EMAIL_EXISTS ]] && echo 1 || echo 0)"
call_api POST /admin/admins "$(json_from_env '{"email":"$RBAC_OTHER_EMAIL","password":"$SMOKE_PASSWORD","full_name":"Không được","role_id":0}' | sed "s/\"role_id\":0/\"role_id\":$SUPER_ROLE_ID/")" -H "$ADMIN_AUTH_HEADER"
record_check "tạo admin role SUPER_ADMIN → 403 SUPER_ADMIN_NOT_ASSIGNABLE" "$([[ "$HTTP_STATUS" == 403 && "$(body_field message)" == SUPER_ADMIN_NOT_ASSIGNABLE ]] && echo 1 || echo 0)"
call_api GET /admin/admins "" -H "$ADMIN_AUTH_HEADER"
record_check "GET /admin/admins 200, có admin vừa tạo" "$([[ "$HTTP_STATUS" == 200 ]] && grep -q "\"$RBAC_ADMIN_EMAIL\"" "$WORK_DIR/body" && echo 1 || echo 0)"

call_api POST /admin/auth/login "$(json_from_env '{"email":"$RBAC_ADMIN_EMAIL","password":"$SMOKE_PASSWORD"}')"
RBAC_ACCESS_TOKEN="$(body_field access_token)"
RBAC_REFRESH_TOKEN="$(sed -n 's/^vijj_admin_rt=\([^;]*\).*/\1/p' <<<"$(response_header Set-Cookie)")"
check_status "admin role tùy biến đăng nhập 200 (JWT nhận mã role lạ)" 200
RBAC_AUTH_HEADER="Authorization: Bearer $RBAC_ACCESS_TOKEN"
call_api GET /admin/me "" -H "$RBAC_AUTH_HEADER"
record_check "/admin/me của admin mới: đúng role, có code USERS_UPDATE" "$([[ "$HTTP_STATUS" == 200 && "$(body_field role)" == "$RBAC_ROLE_CODE" ]] && has_code USERS_UPDATE && echo 1 || echo 0)"
call_api GET /admin/users "" -H "$RBAC_AUTH_HEADER"
check_status "có USERS_LIST: GET /admin/users 200" 200
call_api DELETE /admin/users/us_khong_co "" -H "$RBAC_AUTH_HEADER"
record_check "không có USERS_DELETE: DELETE → 403 PERMISSION_DENIED" "$([[ "$HTTP_STATUS" == 403 && "$(body_field message)" == PERMISSION_DENIED ]] && echo 1 || echo 0)"
call_api GET /admin/roles "" -H "$RBAC_AUTH_HEADER"
check_status "không có ROLES_LIST: GET /admin/roles → 403" 403
call_api POST /admin/roles '{"code":"KHONG_DUOC","name":"x"}' -H "$RBAC_AUTH_HEADER"
check_status "route SUPER_ADMIN: admin thường POST /admin/roles → 403" 403

call_api PUT "/admin/roles/$RBAC_ROLE_ID/permissions" "{\"permission_ids\":[$P_LIST]}" -H "$ADMIN_AUTH_HEADER"
record_check "bỏ bớt quyền, còn USERS_LIST: 200" "$([[ "$HTTP_STATUS" == 200 && -n "$(body_field permission_ids.0)" && -z "$(body_field permission_ids.1)" ]] && echo 1 || echo 0)"
call_api GET /admin/me "" -H "$RBAC_AUTH_HEADER"
record_check "/admin/me đổi ngay (cache đã xóa): còn USERS_LIST, mất USERS_UPDATE" "$([[ "$HTTP_STATUS" == 200 ]] && has_code USERS_LIST && ! has_code USERS_UPDATE && echo 1 || echo 0)"
call_api PATCH /admin/users/us_khong_co '{"full_name":"x"}' -H "$RBAC_AUTH_HEADER"
record_check "token cũ còn quyền cũ tới khi hết hạn: PATCH qua guard, 404 USER_NOT_FOUND" "$([[ "$HTTP_STATUS" == 404 && "$(body_field message)" == USER_NOT_FOUND ]] && echo 1 || echo 0)"
call_api POST /admin/auth/refresh "" -H "Cookie: vijj_admin_rt=$RBAC_REFRESH_TOKEN"
RBAC_AUTH_HEADER="Authorization: Bearer $(body_field access_token)"
RBAC_REFRESH_TOKEN="$(sed -n 's/^vijj_admin_rt=\([^;]*\).*/\1/p' <<<"$(response_header Set-Cookie)")"
check_status "admin mới làm mới token 200" 200
call_api PATCH /admin/users/us_khong_co '{"full_name":"x"}' -H "$RBAC_AUTH_HEADER"
record_check "token mới không còn USERS_UPDATE: PATCH → 403 PERMISSION_DENIED" "$([[ "$HTTP_STATUS" == 403 && "$(body_field message)" == PERMISSION_DENIED ]] && echo 1 || echo 0)"

call_api DELETE "/admin/roles/$RBAC_ROLE_ID" "" -H "$ADMIN_AUTH_HEADER"
record_check "xóa role còn admin giữ → 409 ROLE_IN_USE" "$([[ "$HTTP_STATUS" == 409 && "$(body_field message)" == ROLE_IN_USE ]] && echo 1 || echo 0)"
call_api PATCH "/admin/admins/$RBAC_ADMIN_ID" "{\"role_id\":$STAFF_ROLE_ID}" -H "$ADMIN_AUTH_HEADER"
record_check "gán role khác cho admin 200 (role.code = STAFF)" "$([[ "$HTTP_STATUS" == 200 && "$(body_field role.code)" == STAFF ]] && echo 1 || echo 0)"
call_api DELETE "/admin/roles/$RBAC_ROLE_ID" "" -H "$ADMIN_AUTH_HEADER"
check_status "hết người giữ thì xóa role được 204" 204
call_api POST /admin/roles "$(json_from_env '{"code":"$RBAC_TEMP_ROLE_CODE","name":"Role tạm"}')" -H "$ADMIN_AUTH_HEADER"
RBAC_TEMP_ROLE_ID="$(body_field id)"
call_api PATCH "/admin/roles/$RBAC_TEMP_ROLE_ID" '{"name":"Role tạm đã đổi tên"}' -H "$ADMIN_AUTH_HEADER"
record_check "đổi tên role tùy biến 200" "$([[ "$HTTP_STATUS" == 200 && "$(body_field name)" == "Role tạm đã đổi tên" ]] && echo 1 || echo 0)"
call_api PUT "/admin/roles/$RBAC_TEMP_ROLE_ID/permissions" '{"permission_ids":[]}' -H "$ADMIN_AUTH_HEADER"
record_check "gán danh sách quyền rỗng 200 (role không còn quyền)" "$([[ "$HTTP_STATUS" == 200 && -z "$(body_field permission_ids.0)" ]] && echo 1 || echo 0)"
call_api DELETE "/admin/roles/$RBAC_TEMP_ROLE_ID" "" -H "$ADMIN_AUTH_HEADER"
check_status "xóa role không ai giữ 204" 204
call_api POST /admin/roles "$(json_from_env '{"code":"$RBAC_TEMP_ROLE_CODE","name":"Tạo lại"}')" -H "$ADMIN_AUTH_HEADER"
record_check "tạo lại mã role đã xóa → 409 ROLE_CODE_EXISTS" "$([[ "$HTTP_STATUS" == 409 && "$(body_field message)" == ROLE_CODE_EXISTS ]] && echo 1 || echo 0)"

call_api PATCH "/admin/admins/$ROOT_ADMIN_ID" '{"status":"LOCKED"}' -H "$ADMIN_AUTH_HEADER"
record_check "SUPER_ADMIN tự khóa mình → 403 CANNOT_MODIFY_SELF" "$([[ "$HTTP_STATUS" == 403 && "$(body_field message)" == CANNOT_MODIFY_SELF ]] && echo 1 || echo 0)"
call_api PATCH "/admin/admins/$RBAC_ADMIN_ID" '{}' -H "$ADMIN_AUTH_HEADER"
record_check "PATCH admin {} → 400 EMPTY_UPDATE" "$([[ "$HTTP_STATUS" == 400 && "$(body_field message)" == EMPTY_UPDATE ]] && echo 1 || echo 0)"
call_api PATCH "/admin/admins/$RBAC_ADMIN_ID" '{"status":"LOCKED"}' -H "$ADMIN_AUTH_HEADER"
record_check "khóa admin 200" "$([[ "$HTTP_STATUS" == 200 && "$(body_field status)" == LOCKED ]] && echo 1 || echo 0)"
call_api POST /admin/auth/refresh "" -H "Cookie: vijj_admin_rt=$RBAC_REFRESH_TOKEN"
check_status "admin bị khóa làm mới token → 401" 401
call_api POST /admin/auth/login "$(json_from_env '{"email":"$RBAC_ADMIN_EMAIL","password":"$SMOKE_PASSWORD"}')"
check_status "admin bị khóa đăng nhập → 401" 401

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
