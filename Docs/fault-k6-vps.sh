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

cat > "$TARGET/run.sh" <<'__FAULTK6_EOF__'
#!/usr/bin/env bash
# Chạy MỘT lượt đo lỗi: tải đều vào competition (qua một đường, ở một chế độ), gây lỗi 30 giây, khôi phục, đo tiếp.
#
#   ./run.sh --fault stop|pause --path http|s1 --mode before|after [--run N]
#
#   fault  stop  = docker stop competition (sập hẳn, cổng từ chối kết nối)
#          pause = docker pause competition (treo: kết nối vẫn mở nhưng không ai trả lời)
#   path   http  = GET /api/competition/public/events
#          s1    = lệnh day-package.get (TCP 4002), chỉ đọc
#   mode   before = gọi thẳng competition (HTTP :3002 hoặc TCP :4002), bỏ qua lớp xử lý
#          after  = đi qua lớp xử lý (HTTP qua gateway; S1 qua scoring, timeout 3 giây)
#
# Chạy TRÊN VPS (cần docker). Chạy ngoài giờ có người dùng và báo nhóm trước: competition của VPS dùng chung sẽ lỗi 30 giây.
#
# Biến môi trường:
#   EVENT_ID, DAY            (path s1) giải và ngày thi đấu có gói ngày công bố
#   VENUE_KEY_FILE           (path s1, mode after) file chứa khóa venue, quyền 0600 (chmod 600); chỉ mount :ro vào k6
#   COMPOSE_PROJECT          (tùy chọn) lọc container theo tên project compose của Coolify khi VPS có nhiều stack trùng tên service
#   NET                      (tùy chọn) mạng Docker để chạy tải; mặc định là mạng của container gateway
#   RABBIT_CONTAINER         mặc định vijj-rabbitmq; SKIP_RMQ_GATE=1 để bỏ điều kiện consumer (chỉ khi thử ở máy dev)
#   RATE=5  PRE_S=30  FAULT_S=30  POST_S=30  GATE_MAX_S=180  OUT_ROOT=<thư mục này>/results
#   K6_IMAGE=grafana/k6:1.0.0
#
# Kết quả: results/<fault>-<path>-<mode>-r<N>/{meta.json, events.jsonl, requests.log|requests.jsonl, load.stdout}.
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
die() { echo "LỖI: $*" >&2; exit 1; }
now_ms() { date +%s%3N; }
# sleep ngắt được: bash chỉ chạy trap SAU KHI lệnh đang chạy xong, nên `sleep 30` làm kill -TERM trễ tới 30 giây
# (competition vẫn đang bị pause). `wait` thì bị tín hiệu ngắt ngay.
nap() { sleep "$1" & wait $!; }

# ── Tham số ──
FAULT='' PATH_KIND='' MODE='' RUN=1
while [ $# -gt 0 ]; do
  case "$1" in
    --fault) FAULT="${2:-}"; shift 2 ;;
    --path)  PATH_KIND="${2:-}"; shift 2 ;;
    --mode)  MODE="${2:-}"; shift 2 ;;
    --run)   RUN="${2:-}"; shift 2 ;;
    *) die "Tham số lạ: $1" ;;
  esac
done
case "$FAULT" in stop|pause) ;; *) die "--fault phải là stop hoặc pause" ;; esac
case "$PATH_KIND" in http|s1) ;; *) die "--path phải là http hoặc s1" ;; esac
case "$MODE" in before|after) ;; *) die "--mode phải là before hoặc after" ;; esac
[[ "$RUN" =~ ^[0-9]+$ ]] || die "--run phải là số"

RATE="${RATE:-5}" PRE_S="${PRE_S:-30}" FAULT_S="${FAULT_S:-30}" POST_S="${POST_S:-30}" GATE_MAX_S="${GATE_MAX_S:-180}"
K6_IMAGE="${K6_IMAGE:-grafana/k6:1.0.0}"
RABBIT_CONTAINER="${RABBIT_CONTAINER:-vijj-rabbitmq}"
MATCH_FINISHED_QUEUE='competition.match-finished' # = MATCH_FINISHED_QUEUE trong @org/messaging/scoring-competition.contract
OUT_ROOT="${OUT_ROOT:-$SCRIPT_DIR/results}"
RUN_DIR="$OUT_ROOT/${FAULT}-${PATH_KIND}-${MODE}-r${RUN}"
LOAD_NAME="faultk6-$$"

if [ "$PATH_KIND" = s1 ]; then
  [ -n "${EVENT_ID:-}" ] && [ -n "${DAY:-}" ] || die "path s1 cần EVENT_ID và DAY"
  if [ "$MODE" = after ]; then
    [ -n "${VENUE_KEY_FILE:-}" ] && [ -r "$VENUE_KEY_FILE" ] || die "path s1 mode after cần VENUE_KEY_FILE đọc được"
    perms="$(stat -c %a "$VENUE_KEY_FILE")"
    [ "$perms" = 600 ] || die "$VENUE_KEY_FILE phải có quyền 0600 (đang $perms): chmod 600"
  fi
fi

# ── Tìm container theo nhãn compose, không theo tên: Coolify sinh tên có hậu tố ngẫu nhiên ──
find_one() {
  local filters=(--filter "label=com.docker.compose.service=$1")
  [ -n "${COMPOSE_PROJECT:-}" ] && filters+=(--filter "label=com.docker.compose.project=$COMPOSE_PROJECT")
  local ids n
  ids="$(docker ps -aq "${filters[@]}")"
  n="$(printf '%s\n' "$ids" | grep -c . || true)"
  [ "$n" -eq 1 ] || die "Tìm thấy $n container cho service '$1' (cần đúng 1). Đặt COMPOSE_PROJECT để lọc."
  printf '%s' "$ids"
}
CID="$(find_one competition)"
GATEWAY_CID="$(find_one gateway)"
SCORING_CID="$(find_one scoring)"
SCORING_IMAGE="$(docker inspect -f '{{.Config.Image}}' "$SCORING_CID")"
NET="${NET:-$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' "$GATEWAY_CID" | grep -v '^vijj-nw$' | head -1)}"
[ -n "$NET" ] || die "Không xác định được mạng Docker của gateway; đặt NET=<tên mạng>"
USER_ARGS=(--user "$(id -u):$(id -g)") # k6/node trong container đọc được file khóa 0600 và ghi được results

mkdir -p "$RUN_DIR"
rm -f "$RUN_DIR/.complete" "$RUN_DIR/.done" "$RUN_DIR/events.jsonl" "$RUN_DIR/requests.log" "$RUN_DIR/requests.jsonl"
ev() { printf '{"ev":"%s","ts":%s}\n' "$1" "$(now_ms)" >> "$RUN_DIR/events.jsonl"; }
log() { printf '[%s] %s\n' "$(date +%T)" "$*"; }

# ── Dọn dẹp: LUÔN chạy, kể cả Ctrl+C, ssh rớt, kill. Đọc trạng thái thật của container, không đoán ──
LOAD_STARTED=0
cleanup() {
  local rc=$?
  trap - EXIT INT TERM HUP PIPE
  touch "$RUN_DIR/.done" # báo cho watchdog biết đã dọn
  if [ "$LOAD_STARTED" = 1 ]; then
    docker stop -t 15 "$LOAD_NAME" >/dev/null 2>&1 || true
    docker logs "$LOAD_NAME" > "$RUN_DIR/load.stdout" 2>&1 || true
    docker rm -f "$LOAD_NAME" >/dev/null 2>&1 || true
  fi
  local state
  state="$(docker inspect -f '{{.State.Status}}' "$CID" 2>/dev/null || echo missing)"
  case "$state" in
    paused)         log "Dọn dẹp: competition đang paused → unpause"; docker unpause "$CID" >/dev/null || true ;;
    exited|created) log "Dọn dẹp: competition đang $state → start"; docker start "$CID" >/dev/null || true ;;
  esac
  # docker stop bằng tay KHÔNG được restart: unless-stopped tự bật lại, nên phải start ở trên.
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
trap 'exit 141' PIPE

# Canh chừng độc lập: nếu chính script này bị kill -9 (không trap được) thì vẫn trả competition về trạng thái chạy.
start_watchdog() {
  nohup setsid bash -c '
    sleep "$1"
    [ -e "$3/.done" ] && exit 0
    st="$(docker inspect -f "{{.State.Status}}" "$2" 2>/dev/null || true)"
    case "$st" in paused) docker unpause "$2" ;; exited|created) docker start "$2" ;; esac
  ' _ "$((FAULT_S + GATE_MAX_S + 60))" "$CID" "$RUN_DIR" >/dev/null 2>&1 &
}

# ── Cổng khỏe: competition mở HTTP (app.listen) TRƯỚC khi nhận TCP và RabbitMQ (startAllMicroservices), nên phải kiểm cả ba ──
probe_http_tcp() {
  docker run --rm --network "$NET" "${USER_ARGS[@]}" "$SCORING_IMAGE" node -e '
    const net = require("node:net");
    const urls = ["http://competition:3002/api/competition/health", "http://scoring:3005/api/scoring/health", "http://gateway:3000/api/health"];
    (async () => {
      for (const u of urls) {
        const r = await fetch(u, { signal: AbortSignal.timeout(3000) });
        if (!r.ok) process.exit(2);
      }
      await new Promise((ok, ko) => {
        const s = net.connect(4002, "competition");
        s.setTimeout(3000, () => ko(new Error("tcp timeout")));
        s.on("connect", () => { s.destroy(); ok(); });
        s.on("error", ko);
      });
    })().then(() => process.exit(0), () => process.exit(1));' >/dev/null 2>&1
}
rmq_consumers() {
  # -u rabbitmq: docker exec mặc định chạy bằng root, dễ tạo .erlang.cookie thuộc root và làm hỏng RabbitMQ (xem docker-compose.infra.yml)
  docker exec -u rabbitmq "$RABBIT_CONTAINER" rabbitmqctl -q list_queues name consumers 2>/dev/null \
    | awk -v q="$MATCH_FINISHED_QUEUE" '$1 == q { print $2 }'
}
is_healthy() {
  probe_http_tcp || return 1
  [ "${SKIP_RMQ_GATE:-0}" = 1 ] && return 0
  local c; c="$(rmq_consumers || true)"
  [ "${c:-0}" -ge 1 ] 2>/dev/null
}
wait_healthy() {
  local deadline=$(( $(date +%s) + $1 ))
  until is_healthy; do
    [ "$(date +%s)" -lt "$deadline" ] || return 1
    nap 2
  done
}

# ── Tải ──
start_load() {
  local common=(--network "$NET" "${USER_ARGS[@]}" -v "$RUN_DIR:/out" -e "RATE=$RATE")
  if [ "$PATH_KIND" = http ]; then
    docker run -d --name "$LOAD_NAME" "${common[@]}" -v "$SCRIPT_DIR:/scripts:ro" \
      -e "MODE=$MODE" -e DIRECT_URL=http://competition:3002 -e GATEWAY_URL=http://gateway:3000 \
      "$K6_IMAGE" run --no-usage-report --console-output /out/requests.log /scripts/http.js >/dev/null
  elif [ "$MODE" = after ]; then
    docker run -d --name "$LOAD_NAME" "${common[@]}" -v "$SCRIPT_DIR:/scripts:ro" \
      -v "$VENUE_KEY_FILE:/secrets/venue-key:ro" \
      -e SCORING_URL=http://scoring:3005 -e "EVENT_ID=$EVENT_ID" -e "DAY=$DAY" \
      "$K6_IMAGE" run --no-usage-report --console-output /out/requests.log /scripts/s1.js >/dev/null
  else
    docker run -d --name "$LOAD_NAME" "${common[@]}" -w /app \
      -v "$SCRIPT_DIR/s1-probe.mjs:/app/s1-probe.mjs:ro" \
      -e COMPETITION_TCP_HOST=competition -e COMPETITION_TCP_PORT=4002 -e "EVENT_ID=$EVENT_ID" -e "DAY=$DAY" \
      -e OUT_FILE=/out/requests.jsonl "$SCORING_IMAGE" node /app/s1-probe.mjs >/dev/null
  fi
  LOAD_STARTED=1
}
# k6 ghi requests.log, probe ghi requests.jsonl; ls trả mã 2 khi thiếu một trong hai nên không dùng ở đây (set -e + pipefail).
requests_file() {
  local p
  for p in "$RUN_DIR/requests.log" "$RUN_DIR/requests.jsonl"; do
    [ -e "$p" ] && { printf '%s' "$p"; return 0; }
  done
  return 1
}

inject()  { case "$FAULT" in stop) docker stop -t 10 "$CID" >/dev/null ;; pause) docker pause "$CID" >/dev/null ;; esac; }
recover() { case "$FAULT" in stop) docker start "$CID" >/dev/null ;; pause) docker unpause "$CID" >/dev/null ;; esac; }

# ── Lượt đo ──
cat > "$RUN_DIR/meta.json" <<META
{"fault":"$FAULT","path":"$PATH_KIND","mode":"$MODE","run":$RUN,"rate":$RATE,"preS":$PRE_S,"faultS":$FAULT_S,"postS":$POST_S,"k6Image":"$K6_IMAGE","scoringImage":"$SCORING_IMAGE","startedAt":"$(date -u +%FT%TZ)"}
META

log "Lượt ${FAULT}/${PATH_KIND}/${MODE}/r${RUN}: mạng=$NET competition=${CID:0:12}"
log "Chờ hệ thống khỏe trước khi bắt đầu (tối đa ${GATE_MAX_S}s)…"
wait_healthy "$GATE_MAX_S" || die "Hệ thống chưa khỏe (competition HTTP/TCP, scoring, gateway, consumer RabbitMQ); không gây lỗi."
if [ "$PATH_KIND" = s1 ] && [ "$MODE" = before ]; then
  docker run --rm "${USER_ARGS[@]}" "$SCORING_IMAGE" node -e 'require("@nestjs/microservices");require("rxjs")' \
    || die "Image scoring thiếu @nestjs/microservices hoặc rxjs: probe S1 không chạy được"
fi

ev load_start
start_load
log "Chờ tải bắt đầu chảy…"
for _ in $(seq 1 60); do
  f="$(requests_file || true)"
  [ -n "$f" ] && [ -s "$f" ] && break
  nap 1
done
[ -n "$(requests_file || true)" ] || die "Tải không ghi được dòng nào sau 60 giây (xem docker logs $LOAD_NAME)"

log "Pha trước lỗi: ${PRE_S}s"
nap "$PRE_S"
f="$(requests_file)"
# Kịch bản sai (EVENT_ID, DAY, khóa) thì mọi request đều lỗi: phải biết TRƯỚC khi gây lỗi, không đổ cho lượt stop/pause.
grep -Eq 'status[\\"]*:200[,}]' "$f" || die "Trước khi gây lỗi chưa có request nào trả 200: kiểm EVENT_ID, DAY, khóa venue, địa chỉ. Không gây lỗi."

start_watchdog
log "GÂY LỖI: $FAULT competition trong ${FAULT_S}s"
ev fault_cmd
inject
ev fault_start
nap "$FAULT_S"

log "KHÔI PHỤC competition"
ev recover
recover
log "Chờ khỏe lại (tối đa ${GATE_MAX_S}s)…"
if wait_healthy "$GATE_MAX_S"; then
  ev healthy
else
  ev unhealthy
  die "competition không khỏe lại sau ${GATE_MAX_S}s"
fi

log "Pha sau khôi phục: ${POST_S}s"
nap "$POST_S"
ev load_end
docker stop -t 15 "$LOAD_NAME" >/dev/null 2>&1 || true
docker logs "$LOAD_NAME" > "$RUN_DIR/load.stdout" 2>&1 || true
docker rm -f "$LOAD_NAME" >/dev/null 2>&1 || true
LOAD_STARTED=0
touch "$RUN_DIR/.complete"
log "Xong: $RUN_DIR ($(grep -c . "$(requests_file)") dòng)"
__FAULTK6_EOF__

cat > "$TARGET/run-matrix.sh" <<'__FAULTK6_EOF__'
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
__FAULTK6_EOF__

cat > "$TARGET/http.js" <<'__FAULTK6_EOF__'
// Tải đọc công khai: GET /api/competition/public/events.
//   MODE=before → gọi THẲNG competition (DIRECT_URL, vd http://competition:3002), không qua lớp xử lý.
//   MODE=after  → gọi qua gateway (GATEWAY_URL, vd http://gateway:3000): proxy timeout 10 giây, 503/504 có requestId.
// Tải MỞ (constant-arrival-rate): request gửi đều dù request trước chưa xong. Tải đóng (VU chờ response rồi mới gửi tiếp)
// sẽ làm cột "trước" trông thành công hơn khi pause: VU treo thì ngừng gửi, nên ít request hỏng được ghi nhận.
import http from 'k6/http';
import { logDone, logSent } from './lib/log.js';

const MODE = __ENV.MODE;
if (MODE !== 'before' && MODE !== 'after') {
  throw new Error('MODE phải là before hoặc after');
}
const BASE = MODE === 'before' ? __ENV.DIRECT_URL : __ENV.GATEWAY_URL;
if (!BASE)
  throw new Error('Thiếu DIRECT_URL (before) hoặc GATEWAY_URL (after)');

const RATE = Number(__ENV.RATE || 5); // request mỗi giây
const DURATION = __ENV.DURATION || '900s'; // run.sh dừng k6 sớm hơn khi xong lượt đo
// Mỗi request treo giữ một VU: tối đa RATE × 30 giây = 150 request treo cùng lúc khi pause; cấp 200 VU, tối đa gấp đôi.
// (Mỗi VU vài MB: không cấp dư nhiều trên VPS dùng chung. Thiếu VU thì analyze.mjs cảnh báo số request gửi bị hụt.)
const PRE_VUS = Number(__ENV.PRE_VUS || RATE * 40);
const MAX_VUS = Number(__ENV.MAX_VUS || PRE_VUS * 2);
// "Trước": 120 giây để request treo còn treo khi tới lúc khôi phục, k6 không tự cắt giùm. "Sau": gateway tự cắt ở 10 giây.
const TIMEOUT = MODE === 'before' ? '120s' : '30s';
const URL = `${BASE}/api/competition/public/events`;

export const options = {
  scenarios: {
    load: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: PRE_VUS,
      maxVUs: MAX_VUS,
      gracefulStop: '5s',
    },
  },
};

export default function () {
  const id = `${__VU}-${__ITER}`;
  const ts = Date.now();
  logSent(id, 'http', MODE, ts);
  const res = http.get(URL, { timeout: TIMEOUT });
  logDone(id, 'http', MODE, ts, res);
}
__FAULTK6_EOF__

cat > "$TARGET/s1.js" <<'__FAULTK6_EOF__'
// Tải S1, chế độ "sau": GET /api/scoring/venue/day-package qua scoring (client TCP có timeout 3 giây, toHttpError → 504/503).
// Chế độ "trước" (gọi thẳng TCP 4002 của competition, không timeout) là s1-probe.mjs.
// Chọn day-package vì chỉ ĐỌC: thử trên VPS dùng chung không đổi trạng thái trận nào.
//   Cần: SCORING_URL (vd http://scoring:3005), EVENT_ID, DAY, và khóa venue ở file /secrets/venue-key (mount :ro).
// Khóa đọc từ file, không qua biến môi trường hay tham số dòng lệnh (lộ trong `docker inspect`, `ps`), và không bao giờ in ra.
import http from 'k6/http';
import { logDone, logSent } from './lib/log.js';

const SCORING_URL = __ENV.SCORING_URL;
if (!SCORING_URL) throw new Error('Thiếu SCORING_URL');
if (!__ENV.EVENT_ID || !__ENV.DAY) throw new Error('Thiếu EVENT_ID hoặc DAY');
const VENUE_KEY = open('/secrets/venue-key').trim();
if (!VENUE_KEY) throw new Error('File /secrets/venue-key rỗng');

const MODE = 'after';
const RATE = Number(__ENV.RATE || 5);
const DURATION = __ENV.DURATION || '900s';
const PRE_VUS = Number(__ENV.PRE_VUS || RATE * 40);
const MAX_VUS = Number(__ENV.MAX_VUS || PRE_VUS * 2);
const URL = `${SCORING_URL}/api/scoring/venue/day-package?eventId=${__ENV.EVENT_ID}&day=${__ENV.DAY}`;
const PARAMS = { timeout: '30s', headers: { 'x-venue-key': VENUE_KEY } };

export const options = {
  scenarios: {
    load: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: PRE_VUS,
      maxVUs: MAX_VUS,
      gracefulStop: '5s',
    },
  },
};

export default function () {
  const id = `${__VU}-${__ITER}`;
  const ts = Date.now();
  logSent(id, 's1', MODE, ts);
  const res = http.get(URL, PARAMS);
  logDone(id, 's1', MODE, ts, res);
}
__FAULTK6_EOF__

cat > "$TARGET/s1-probe.mjs" <<'__FAULTK6_EOF__'
// S1, chế độ "trước": gọi THẲNG TCP của competition (day-package.get), KHÔNG có timeout() như scoring.
// Dùng đúng client của Nest (ClientProxyFactory, Transport.TCP) như scoring để so sánh công bằng: chỉ khác là thiếu lớp
// timeout() và toHttpError. Gửi đều RATE lệnh mỗi giây (tải mở), không chờ lệnh trước xong.
// Chạy trong container tạm dựng từ image scoring (đã có @nestjs/microservices, rxjs); mount file này vào /app.
// Ghi mỗi lệnh hai dòng JSON cùng khuôn với lib/log.js ra OUT_FILE.
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ClientProxyFactory, Transport } = require('@nestjs/microservices');
const { firstValueFrom } = require('rxjs');

const HOST = process.env.COMPETITION_TCP_HOST ?? 'competition';
const PORT = Number(process.env.COMPETITION_TCP_PORT ?? 4002);
const RATE = Number(process.env.RATE ?? 5);
const DURATION_S = Number(process.env.DURATION_S ?? 900);
const OUT_FILE = process.env.OUT_FILE ?? '/out/requests.jsonl';
const PATTERN = 'day-package.get'; // = DAY_PACKAGE_GET trong @org/messaging/scoring-competition.contract
const payload = {
  eventId: Number(process.env.EVENT_ID),
  day: Number(process.env.DAY),
};
if (!Number.isInteger(payload.eventId) || !Number.isInteger(payload.day)) {
  console.error('Thiếu EVENT_ID hoặc DAY');
  process.exit(2);
}

const write = (rec) => appendFileSync(OUT_FILE, JSON.stringify(rec) + '\n');
const client = ClientProxyFactory.create({
  transport: Transport.TCP,
  options: { host: HOST, port: PORT },
});
// Lỗi socket không bắt được sẽ làm probe chết giữa lượt đo; lỗi của từng lệnh đã ghi ở dòng "done".
process.on('uncaughtException', () => {});
process.on('unhandledRejection', () => {});

// Lỗi socket của Node có `code`; lỗi do Nest bọc chỉ còn trong message (vd. "read ECONNRESET").
function errorCode(error) {
  if (typeof error?.code === 'string') return error.code;
  return /\bE[A-Z]{3,}\b/.exec(String(error?.message ?? error))?.[0];
}

let seq = 0;
function fire() {
  const id = `p-${seq++}`;
  const ts = Date.now();
  write({ ev: 'sent', id, path: 's1', mode: 'before', ts });
  firstValueFrom(client.send(PATTERN, payload)).then(
    () =>
      write({
        ev: 'done',
        id,
        path: 's1',
        mode: 'before',
        ts,
        td: Date.now(),
        status: 200,
      }),
    (error) =>
      write({
        ev: 'done',
        id,
        path: 's1',
        mode: 'before',
        ts,
        td: Date.now(),
        status: 0,
        errCode: errorCode(error),
        err: String(error?.message ?? error),
      }),
  );
}

const timer = setInterval(fire, 1000 / RATE);
function stop() {
  clearInterval(timer);
  client.close();
  process.exit(0);
}
setTimeout(stop, DURATION_S * 1000);
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
__FAULTK6_EOF__

cat > "$TARGET/lib/log.js" <<'__FAULTK6_EOF__'
// Mỗi request ghi HAI dòng JSON qua console.log (k6 chạy với --console-output):
//   {"ev":"sent", ...}  ngay trước khi gửi
//   {"ev":"done", ...}  khi có kết quả
// Request treo mãi (không bao giờ có dòng "done") vẫn đếm được nhờ dòng "sent".
// Không dùng http_req_duration của k6: số này không tính DNS và thời gian nối. Giờ lấy bằng Date.now() ở cả hai đầu.

export function logSent(id, path, mode, ts) {
  console.log(JSON.stringify({ ev: 'sent', id, path, mode, ts }));
}

// Đọc mã lỗi từ thân JSON khi server trả 4xx/5xx; 2xx không parse cho nhẹ.
function readErrorBody(res) {
  if (res.status < 400) return {};
  try {
    const body = JSON.parse(res.body);
    return { code: body.code, rid: body.requestId, svc: body.service };
  } catch (_) {
    return {};
  }
}

export function logDone(id, path, mode, ts, res) {
  const rec = {
    ev: 'done',
    id,
    path,
    mode,
    ts,
    td: Date.now(),
    status: res.status,
  };
  if (res.status === 0) {
    rec.errCode = res.error_code;
    rec.err = res.error;
  } else {
    Object.assign(rec, readErrorBody(res));
  }
  console.log(JSON.stringify(rec));
}
__FAULTK6_EOF__

cat > "$TARGET/RUNBOOK.md" <<'__FAULTK6_EOF__'
# Đo lỗi competition trên VPS: hướng dẫn thao tác

Người làm: một thành viên có quyền `docker` trên VPS chạy ViJJ (Coolify). Mất khoảng 1,5 giờ, trong đó chạy máy khoảng 1 giờ.

## Việc này làm gì

Gây lỗi service `competition` (dừng hẳn, rồi đóng băng) mỗi lần 30 giây, trong lúc có tải đều 5 request/giây, để đo:
gọi thẳng thì chờ bao lâu, qua gateway/scoring thì chờ bao lâu và nhận lỗi gì. Kết quả dùng cho chương "Độ tin cậy và xử lý lỗi".

**Mỗi lượt đo làm `competition` lỗi 30 giây trên hệ thống thật.** Chạy ngoài giờ có người dùng và báo nhóm trước khi bắt đầu.

## Cần xin người gửi trước

| Thứ                                                                    | Dùng để                       |
| ---------------------------------------------------------------------- | ----------------------------- |
| Khóa venue (giá trị `SCORING_VENUE_API_KEY` trong Coolify)             | Gọi `day-package` qua scoring |
| `EVENT_ID` của một giải có gói ngày đã công bố, và `DAY` (thường là 1) | Request S1 chỉ-đọc            |

Không dán khóa vào chat công khai hay commit vào git.

## Yêu cầu máy

`docker` dùng được không cần sudo (hoặc chạy bằng root), `bash`, `tmux` (khuyên dùng), có Internet để kéo image `grafana/k6:1.0.0`.
Không cần cài k6, Node hay gì khác lên VPS.

## Các bước

### 1. Chuẩn bị (làm một lần)

```bash
cd ~/fault-k6
docker ps >/dev/null && echo "docker ok"
docker ps --format '{{.Names}}' | grep -i rabbit        # tên container RabbitMQ; nếu khác vijj-rabbitmq:
# export RABBIT_CONTAINER=<tên>

# Tên project compose của Coolify (phải in ra đúng 1 tên):
export COMPOSE_PROJECT=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' \
  $(docker ps -q --filter label=com.docker.compose.service=competition))
echo "$COMPOSE_PROJECT"
```

Nếu `docker ps -q --filter ...` ra 0 hoặc nhiều hơn 1 container thì dừng lại và hỏi người gửi.

### 2. Khóa venue vào file quyền 0600

```bash
install -m 600 /dev/null ~/fault-k6/venue-key
read -rs K && printf '%s' "$K" > ~/fault-k6/venue-key; unset K      # dán khóa, bấm Enter (không hiện ra màn hình)
```

### 3. Kiểm tra giải và khóa trước khi gây lỗi

```bash
curl -s https://api.anhpddev.com/api/competition/public/events | head -c 400      # danh sách giải, xem id
curl -s -H "x-venue-key: $(cat ~/fault-k6/venue-key)" \
  "https://api.anhpddev.com/api/scoring/venue/day-package?eventId=<ID>&day=1" | head -c 300
```

Lệnh thứ hai phải ra JSON có dữ liệu trận. Ra `VENUE_KEY_INVALID` (401) là sai khóa; ra 404 là giải không công bố hoặc sai ngày.

```bash
export EVENT_ID=<ID> DAY=1 VENUE_KEY_FILE=$HOME/fault-k6/venue-key
```

### 4. Chạy thử MỘT lượt (khoảng 2–3 phút)

```bash
./run.sh --fault pause --path http --mode after --run 1
```

Đạt khi:

- dòng cuối là `Xong: .../results/pause-http-after-r1`;
- `docker ps` cho thấy `competition` đang `Up` và healthy;
- `grep -c 'status.*:504' results/pause-http-after-r1/requests.log` ra số lớn hơn 0 (gateway đã trả 504).

Thử thêm lượt dùng probe trong image scoring:

```bash
./run.sh --fault stop --path s1 --mode before --run 1
```

Nếu một trong hai lượt lỗi: **dừng, đừng chạy ma trận**, gửi lại dòng lỗi cuối và file `results/<lượt>/load.stdout`.

### 5. Chạy cả ma trận (24 lượt, khoảng 1 giờ)

```bash
tmux new -s fault           # để ssh rớt không mất
./run-matrix.sh
```

Bị ngắt thì chạy lại đúng lệnh `./run-matrix.sh`: lượt đã xong được bỏ qua. `tmux attach -t fault` để quay lại.

### 6. Đóng gói và gửi lại kết quả

```bash
cd ~/fault-k6 && tar czf fault-k6-results.tar.gz results
ls -la fault-k6-results.tar.gz
```

Gửi file `fault-k6-results.tar.gz` cho người gửi. Dữ liệu chỉ để nội bộ, đừng đưa lên git hay chỗ công khai.
Dọn khóa sau khi xong: `shred -u ~/fault-k6/venue-key` (hoặc `rm`).

### 7. Kiểm tra lại hệ thống

```bash
docker ps --filter label=com.docker.compose.service=competition      # Up, healthy
```

Mở trang giải trên web production, thấy tải bình thường.

## Gặp sự cố

| Tình huống                                      | Làm gì                                                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Bấm Ctrl+C giữa chừng                           | An toàn: script tự `unpause` hoặc `start` lại `competition`. Kiểm tra bằng `docker ps`                   |
| Mất ssh, script chết đột ngột                   | Có watchdog tự trả `competition` về trạng thái chạy sau khoảng 4–5 phút. Muốn ngay thì làm tay (dưới)    |
| `competition` vẫn paused                        | `docker unpause <id>`                                                                                    |
| `competition` đang exited                       | `docker start <id>`                                                                                      |
| `Tìm thấy 0 container` hoặc nhiều hơn 1         | Kiểm tra lại `COMPOSE_PROJECT` ở bước 1                                                                  |
| `Hệ thống chưa khỏe ... không gây lỗi`          | Có service chưa healthy hoặc RabbitMQ chưa có consumer. Chờ ổn định rồi chạy lại; script chưa gây lỗi gì |
| `Trước khi gây lỗi chưa có request nào trả 200` | Sai `EVENT_ID`/`DAY`/khóa. Quay lại bước 3                                                               |
| `Image scoring thiếu @nestjs/microservices`     | Báo người gửi; chỉ ảnh hưởng đường `s1` chế độ `before`                                                  |

Lấy `<id>`: `docker ps -a --filter label=com.docker.compose.service=competition -q`.

## Biến tùy chọn

`RATE` (mặc định 5 request/giây), `PRE_S`/`FAULT_S`/`POST_S` (mặc định 30 giây mỗi pha), `GATE_MAX_S` (chờ khỏe lại tối đa, mặc định 180),
`K6_IMAGE`, `NET` (mạng Docker; mặc định tự lấy từ container gateway), `RABBIT_CONTAINER`. Đừng đổi các giá trị này khi chạy ma trận thật,
trừ khi người gửi yêu cầu.
__FAULTK6_EOF__

chmod +x "$TARGET/run.sh" "$TARGET/run-matrix.sh"
echo
echo "Đã giải nén vào: $TARGET"
ls -R "$TARGET" | sed 's/^/  /'
echo
echo "Bước tiếp theo: đọc $TARGET/RUNBOOK.md (cần xin người gửi khóa venue và EVENT_ID)."
