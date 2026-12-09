// Lệnh tiện ích cho scoring-venue trên laptop sân. Chạy từ thư mục BE-Jujitsu:
//   node scripts/scoring-venue-local.mjs pull <eventId> <day>
//     Kéo gói ngày từ writer production (kênh V) về file JSON, để venue nạp vào Redis lúc khởi động (không tốn trận
//     thật, chấm lại được nhiều lần). Cần Internet; chạy lại khi BTC công bố lại lịch.
// Sau này thêm: `outbox` (in hàng lệnh chờ gửi), `reset <matchId>` (xóa khóa Redis của trận để chấm lại).
// Biến môi trường (tùy chọn):
//   VENUE_API_KEY  khóa kênh V; không có thì đọc VENUE_KEY_FILE (dòng VENUE_API_KEY=) rồi apps/scoring-venue/.env.
//   WRITER_URL     mặc định lấy ở apps/scoring-venue/.env, không có thì https://api.anhpddev.com/api/scoring/venue
//   OUT            file ghi ra, mặc định apps/scoring-venue/data/day-package-<eventId>-<day>.json
// Không bao giờ in khóa.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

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

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command !== 'pull') {
    console.log(
      'Cách dùng: node scripts/scoring-venue-local.mjs pull <eventId> <day>',
    );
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
