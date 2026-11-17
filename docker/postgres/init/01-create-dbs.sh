#!/usr/bin/env bash
# Mỗi service một database và một user. User của service này KHÔNG có quyền trên database khác.
# Docker tự chạy file này MỘT LẦN, lúc volume postgres_data còn trống.
# Phải là .sh, không phải .sql: file .sql không thay được biến môi trường,
# nên mật khẩu truyền vào psql bằng -v và dùng dạng :'tên_biến'.
set -euo pipefail
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v identity_pw="$IDENTITY_DB_PASSWORD" \
  -v competition_pw="$COMPETITION_DB_PASSWORD" \
  -v commerce_pw="$COMMERCE_DB_PASSWORD" <<'EOSQL'
CREATE USER identity_user    WITH PASSWORD :'identity_pw';
CREATE USER competition_user WITH PASSWORD :'competition_pw';
CREATE USER commerce_user    WITH PASSWORD :'commerce_pw';

CREATE DATABASE identity_db    OWNER identity_user;
CREATE DATABASE competition_db OWNER competition_user;
CREATE DATABASE commerce_db    OWNER commerce_user;

-- Chặn quyền kết nối mặc định của PUBLIC để user khác không vào được
REVOKE CONNECT ON DATABASE identity_db    FROM PUBLIC;
REVOKE CONNECT ON DATABASE competition_db FROM PUBLIC;
REVOKE CONNECT ON DATABASE commerce_db    FROM PUBLIC;
EOSQL
