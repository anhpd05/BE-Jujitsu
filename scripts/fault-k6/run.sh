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
