# Image của service scoring-venue. Build từ thư mục gốc repo (cần libs/ và package-lock.json chung):
#   docker build -f apps/scoring-venue/Dockerfile -t vijj-scoring-venue .
# 6 service có Dockerfile cùng khuôn, chỉ khác dòng ARG APP; sửa một file thì sửa cả 6.
#   ① build: npm ci → nx run scoring-venue:prune → apps/scoring-venue/dist (main.js, package.json, lockfile, lib @org/* nó dùng)
#   ② run: chỉ nhận dist, cài thư viện production; không có source .ts, devDependencies, .env, keys/ (.dockerignore)
# Nền Debian, không dùng alpine: bcrypt là module native, musl của alpine dễ lỗi.
ARG APP=scoring-venue

FROM node:24-bookworm-slim AS build
ARG APP
WORKDIR /repo
# Build một lần: không cần tiến trình nền của Nx, không gọi Nx Cloud
ENV NX_DAEMON=false NX_NO_CLOUD=true
COPY . .
RUN npm ci
# NODE_ENV=production chỉ cho lệnh build (webpack bỏ đường dẫn tuyệt đối trong sourcemap); đặt ở ENV thì npm ci bỏ
# devDependencies, mất Nx và webpack.
RUN NODE_ENV=production npx nx run ${APP}:prune

FROM node:24-bookworm-slim AS run
ARG APP
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /repo/apps/${APP}/dist ./
# npm install, không dùng npm ci: Nx 24 prune-lockfile đặt sai chỗ gói lồng nhau khi cây có firebase-admin, npm ci báo
# "Missing ... from lock file"; npm install giữ phiên bản đã khóa, chỉ bù gói bị đặt sai.
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
USER node
CMD ["node", "main.js"]
