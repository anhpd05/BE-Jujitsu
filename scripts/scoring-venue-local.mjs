// Lệnh tiện ích cho scoring-venue trên laptop sân. Chạy từ thư mục BE-Jujitsu:
//   node scripts/scoring-venue-local.mjs pull <eventId> <day>
//     Kéo gói ngày từ writer production (kênh V) về file JSON, để venue nạp vào Redis lúc khởi động (không tốn trận
//     thật, chấm lại được nhiều lần). Cần Internet; chạy lại khi BTC công bố lại lịch.
//   node scripts/scoring-venue-local.mjs reset
//     Xóa trận đang chấm, mọi khóa venue:match:* (detail, đồng hồ, y tế, nhật ký, phiếu), PIN, phiên giám định, ghế
//     chờ và hàng lệnh chờ trong Redis local (giữ gói ngày, phiên bàn) để mở trận lại từ đầu khi thử. Từ chối khi
//     OUTBOX_SEND=on mà hàng còn lệnh chưa gửi lên cloud. F5 các tab sau khi chạy.
//   node scripts/scoring-venue-local.mjs outbox [skip]
//     In hàng lệnh chờ lên cloud và lỗi đang dừng hàng. `skip` bỏ lệnh đầu hàng khi cloud từ chối hẳn lệnh đó, rồi
//     bàn bấm "Gửi lại" để venue gửi tiếp.
// Biến môi trường (tùy chọn):
//   VENUE_API_KEY  khóa kênh V; không có thì đọc VENUE_KEY_FILE (dòng VENUE_API_KEY=) rồi apps/scoring-venue/.env.
//   WRITER_URL     mặc định lấy ở apps/scoring-venue/.env, không có thì https://api.anhpddev.com/api/scoring/venue
//   OUT            file ghi ra, mặc định apps/scoring-venue/data/day-package-<eventId>-<day>.json
// Không bao giờ in khóa.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createClient } from 'redis';

const VENUE_ENV_FILE = 'apps/scoring-venue/.env';
const DEFAULT_WRITER_URL = 'https://api.anhpddev.com/api/scoring/venue';
const REQUEST_TIMEOUT_MS = 15_000;

// Đọc KEY=VALUE, bỏ dòng chú thích và ngoặc kép bọc giá trị; không in nội dung file.
function readEnvFile(path) {
  if (!existsSync(path)) return {};
  const values = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match) values[match[1]] = match[2].trimEnd().replace(/^"(.*)"$/, '$1');
  }
  return values;
}

// Khóa theo thứ tự: biến môi trường → file VENUE_KEY_FILE → apps/scoring-venue/.env.
function loadVenueKey() {
  const keyFile = process.env.VENUE_KEY_FILE;
  return (
    process.env.VENUE_API_KEY ||
    (keyFile && readEnvFile(keyFile).VENUE_API_KEY) ||
    readEnvFile(VENUE_ENV_FILE).VENUE_API_KEY
  );
}

// Số nguyên dương từ tham số dòng lệnh, sai dạng thì null.
function parsePositiveInt(text) {
  const number = Number(text);
  return /^\d+$/.test(text ?? '') && Number.isSafeInteger(number) && number > 0
    ? number
    : null;
}

function fail(message) {
  console.error(`FAIL ${message}`);
  process.exitCode = 1;
}

// Kéo gói ngày về file và in tóm tắt: số sàn, số trận, số trận chờ đấu đủ hai góc (chấm thật được).
async function pull(eventId, day) {
  const key = loadVenueKey();
  if (!key)
    return fail(
      `thiếu VENUE_API_KEY (biến môi trường, VENUE_KEY_FILE hoặc ${VENUE_ENV_FILE})`,
    );
  const writerUrl = (
    process.env.WRITER_URL ||
    readEnvFile(VENUE_ENV_FILE).WRITER_URL ||
    DEFAULT_WRITER_URL
  ).replace(/\/+$/, '');
  const outPath =
    process.env.OUT ||
    `apps/scoring-venue/data/day-package-${eventId}-${day}.json`;

  // Bước 1: gọi writer. Lỗi mạng có thể lặp lại URL kèm header, nên xóa khóa khỏi message trước khi in.
  let response;
  try {
    response = await fetch(
      `${writerUrl}/day-package?eventId=${eventId}&day=${day}`,
      {
        headers: { 'x-venue-key': key },
        redirect: 'error', // không chuyển tiếp khóa sân tới host khác
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
  } catch (error) {
    return fail(
      `gọi writer lỗi: ${error.message.replaceAll(key, '[redacted]')}`,
    );
  }

  // Bước 2: chỉ nhận 200 có JSON; lỗi thì in mã HTTP và code của writer (VENUE_KEY_INVALID, DAY_NOT_PUBLISHED…).
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  if (response.status !== 200 || !body || !Array.isArray(body.slots))
    return fail(`writer trả HTTP ${response.status} code=${body?.code ?? '-'}`);
  // Writer trả đúng giải/ngày đã hỏi thì mới ghi đè, để không thay file tốt bằng gói của giải khác.
  if (body.event_id !== eventId || body.day !== day)
    return fail(
      `writer trả gói giải ${body.event_id} ngày ${body.day}, khác yêu cầu ${eventId}/${day}`,
    );

  // Bước 3: ghi JSON đẹp (thụt 2 dấu cách) để đọc, sửa tay khi thử.
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(body, null, 2)}\n`);

  const matches = body.slots.flatMap((slot) => slot.matches);
  const readyCount = matches.filter(
    (match) =>
      match.status === 'SCHEDULED' && match.red.known && match.blue.known,
  ).length;
  console.log(`PASS pull ${body.event_name} ngày ${body.day} → ${outPath}`);
  console.log(
    `  ${body.slots.length} sàn, ${matches.length} trận, ${readyCount} trận chờ đấu đủ 2 góc`,
  );
  for (const slot of body.slots)
    console.log(
      `  ${slot.name} ${slot.start_time}: ${slot.matches.length} trận`,
    );
}

// Khóa Redis của venue, giống apps/scoring-venue/src/common/constants.ts.
const SLOT_MATCH_KEY = 'venue:slot:match';
// Ghế chờ sau khi bàn rời sàn, giống SEATS_CARRY_KEY của constants.ts.
const SEATS_CARRY_KEY = 'venue:seats:carry';
// Khóa của các trận và của việc ghép ghế giám định (PIN, yêu cầu chờ, phiên ghế).
const RESET_PATTERNS = [
  'venue:match:*',
  'venue:pin:*',
  'venue:pin-pending:*',
  'venue:judge-session:*',
];
const OUTBOX_KEY = 'venue:outbox';
const OUTBOX_ERROR_KEY = 'venue:outbox:error';
const OUTBOX_WARNING_KEY = 'venue:outbox:warning';

// Nối Redis local như venue khi `nx serve`: biến môi trường của shell trước, rồi apps/scoring-venue/.env. Thiếu
// REDIS_URL thì báo lỗi, trả null.
async function connectRedis() {
  const redisUrl =
    process.env.REDIS_URL || readEnvFile(VENUE_ENV_FILE).REDIS_URL;
  if (!redisUrl) {
    fail(`thiếu REDIS_URL (biến môi trường hoặc ${VENUE_ENV_FILE})`);
    return null;
  }
  return createClient({ url: redisUrl }).connect();
}

// Xóa trận đang chấm, khóa các trận và outbox trong Redis local; giữ gói ngày và phiên bàn.
async function reset() {
  const outboxSend =
    process.env.OUTBOX_SEND || readEnvFile(VENUE_ENV_FILE).OUTBOX_SEND;
  const redis = await connectRedis();
  if (!redis) return;
  try {
    // WATCH outbox: venue thêm hoặc gửi lệnh giữa lúc kiểm và lúc xóa thì transaction bị hủy, không xóa nhầm.
    await redis.watch(OUTBOX_KEY);
    const pending = await redis.lLen(OUTBOX_KEY);
    // Đang gửi thật mà còn lệnh chờ: xóa là mất kết quả cần lên cloud.
    if (outboxSend === 'on' && pending > 0)
      return fail(
        `OUTBOX_SEND=on và outbox còn ${pending} lệnh chưa gửi; chờ gửi xong hoặc đặt OUTBOX_SEND=off`,
      );
    const matchKeys = [];
    for (const pattern of RESET_PATTERNS)
      for await (const keys of redis.scanIterator({ MATCH: pattern }))
        matchKeys.push(...keys);
    let replies;
    try {
      replies = await redis
        .multi()
        .del([
          SLOT_MATCH_KEY,
          SEATS_CARRY_KEY,
          OUTBOX_KEY,
          OUTBOX_ERROR_KEY,
          OUTBOX_WARNING_KEY,
          ...matchKeys,
        ])
        .exec();
    } catch (error) {
      if (error?.name !== 'WatchError') throw error;
    }
    if (!replies)
      return fail(
        'outbox vừa thay đổi trong lúc reset, chưa xóa gì; chạy lại lệnh',
      );
    console.log(
      `PASS reset: xóa ${replies[0]} khóa (${matchKeys.length} khóa trận và ghép ghế, ${pending} lệnh outbox). F5 các tab.`,
    );
  } finally {
    await redis.quit();
  }
}

// Tên lệnh outbox, giống describeItem của apps/scoring-venue (outbox.service.ts).
function describeItem(item) {
  if (item.kind === 'open') return `Lệnh mở trận ${item.matchId}`;
  if (item.kind === 'abort') return `Lệnh rời trận ${item.matchId}`;
  if (item.kind === 'round')
    return `Phiếu hiệp ${item.round} trận ${item.matchId}`;
  return `Kết quả trận ${item.matchId}`;
}

// Lý do dừng hàng sau khi đã bỏ lệnh: venue vẫn dừng (tới khi bàn bấm "Gửi lại"), chạy skip lần nữa thì bị từ chối.
const SKIPPED_PREFIX = 'Đã bỏ ';

// In hàng lệnh chờ lên cloud (đầu hàng trước) và lỗi đang dừng hàng. `skip`: bỏ lệnh đầu hàng, dùng khi cloud từ chối
// hẳn lệnh đó (ví dụ trận đã có kết quả trên cloud). Chỉ bỏ khi hàng đang dừng vì lệnh đầu bị từ chối (venue không gửi
// lệnh nào lúc đó) và mỗi lần dừng chỉ bỏ một lệnh, để không bỏ nhầm lệnh kế; bàn bấm "Gửi lại" để venue gửi tiếp.
async function outbox(skip) {
  const redis = await connectRedis();
  if (!redis) return;
  try {
    if (skip) {
      // WATCH: venue gửi lại (bàn bấm Gửi lại) giữa lúc đọc và lúc bỏ thì transaction bị hủy, không bỏ nhầm lệnh.
      await redis.watch([OUTBOX_KEY, OUTBOX_ERROR_KEY]);
      const [head, stopped] = await Promise.all([
        redis.lIndex(OUTBOX_KEY, 0),
        redis.get(OUTBOX_ERROR_KEY),
      ]);
      if (!stopped)
        return fail(
          'hàng không dừng vì lỗi; chỉ bỏ được lệnh cloud đã từ chối',
        );
      if (stopped.startsWith(SKIPPED_PREFIX))
        return fail(
          'đã bỏ lệnh bị từ chối; bấm "Gửi lại" trên bàn trước khi bỏ lệnh khác',
        );
      if (head === null) return fail('outbox rỗng, không có lệnh để bỏ');
      const name = describeItem(JSON.parse(head));
      let replies;
      try {
        replies = await redis
          .multi()
          .lPop(OUTBOX_KEY)
          .set(
            OUTBOX_ERROR_KEY,
            `${SKIPPED_PREFIX}${name} (${stopped}); bấm Gửi lại để gửi tiếp`,
          )
          .exec();
      } catch (error) {
        if (error?.name !== 'WatchError') throw error;
      }
      if (!replies)
        return fail('outbox vừa thay đổi, chưa bỏ lệnh nào; chạy lại lệnh');
      console.log(`PASS bỏ ${name}. Bấm "Gửi lại" trên bàn để venue gửi tiếp.`);
    }
    const items = await redis.lRange(OUTBOX_KEY, 0, -1);
    const error = await redis.get(OUTBOX_ERROR_KEY);
    console.log(
      `outbox: ${items.length} lệnh chờ${error ? `, đang dừng: ${error}` : ''}`,
    );
    items.forEach((raw, index) =>
      console.log(`  ${index + 1}. ${describeItem(JSON.parse(raw))}`),
    );
  } finally {
    await redis.quit();
  }
}

const USAGE = [
  'Cách dùng:',
  '  node scripts/scoring-venue-local.mjs pull <eventId> <day>',
  '  node scripts/scoring-venue-local.mjs reset',
  '  node scripts/scoring-venue-local.mjs outbox [skip]',
].join('\n');

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'reset') {
    if (args.length !== 0) return fail('reset không nhận tham số');
    return reset();
  }
  if (command === 'outbox') {
    if (args.length > 1 || (args[0] && args[0] !== 'skip'))
      return fail('outbox chỉ nhận tham số skip');
    return outbox(args[0] === 'skip');
  }
  if (command !== 'pull') {
    console.log(USAGE);
    if (command && command !== '--help') fail(`lệnh không hợp lệ: ${command}`);
    return;
  }
  const eventId = parsePositiveInt(args[0]);
  const day = parsePositiveInt(args[1]);
  if (args.length !== 2 || eventId === null || day === null)
    return fail('cần đúng 2 tham số số nguyên dương: pull <eventId> <day>');
  await pull(eventId, day);
}

main().catch((error) => {
  fail(`script: ${error.message}`);
});
