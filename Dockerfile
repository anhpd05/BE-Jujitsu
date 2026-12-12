# Một Dockerfile cho cả 6 service. Chọn service lúc build:
#   --build-arg APP=gateway|identity|competition|commerce|scoring|scoring-venue
#
#   ① tầng build  ← có toàn bộ source + devDependencies (Nx, webpack, TypeScript)
#        npm ci → nx run $APP:prune → apps/$APP/dist gồm: main.js, package.json, package-lock.json, workspace_modules/
#        (prune = build + ghi package.json chỉ chứa thư viện service đó dùng + chép lib @org/* nó import)
#   ② tầng run    ← chỉ nhận thư mục dist ở ①, cài thư viện production
#        image cuối KHÔNG có source .ts, devDependencies, .env hay keys/ (đã chặn ở .dockerignore)
#
# Image nền Debian (bookworm-slim), không dùng alpine: identity dùng bcrypt (module native); alpine dùng musl, dễ lỗi.
# GitHub Actions build file này (job "images" trong .github/workflows/ci.yml), VPS chỉ kéo image về chạy.

FROM node:24-bookworm-slim AS build
WORKDIR /repo
# NX_DAEMON=false ← build một lần rồi thôi, không cần tiến trình nền của Nx
# NX_NO_CLOUD=true ← không gọi Nx Cloud từ trong lúc build image
ENV NX_DAEMON=false NX_NO_CLOUD=true
COPY . .
RUN npm ci
ARG APP
# NODE_ENV=production chỉ cho lệnh build ← webpack bỏ đường dẫn tuyệt đối trong sourcemap.
# Không đặt ở ENV phía trên: npm ci thấy production sẽ bỏ devDependencies (mất Nx, webpack).
RUN test -n "$APP" || (echo "Thiếu --build-arg APP=<service>" && exit 1)
RUN NODE_ENV=production npx nx run ${APP}:prune

FROM node:24-bookworm-slim AS run
ARG APP
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /repo/apps/${APP}/dist ./
# Cài thư viện theo package-lock.json mà prune sinh ra, bỏ devDependencies. Dùng npm install, không dùng npm ci: Nx 24
# prune-lockfile đặt sai chỗ gói lồng nhau (string-width@7.2.0 dưới typeorm/node_modules) khi cây có firebase-admin,
# npm ci báo "Missing ... from lock file" và dừng; npm install giữ phiên bản đã khóa, chỉ bù gói bị đặt sai.
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
# Chạy bằng user "node" có sẵn trong image, không chạy bằng root
USER node
CMD ["node", "main.js"]
