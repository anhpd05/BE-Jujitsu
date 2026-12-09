// Đóng vai scoring để kiểm competition qua TCP (S1, gói ngày) và RabbitMQ (E1), dùng cho chạy thử và demo.
//   npx nx run-many -t serve -p identity gateway competition --watch=false   (cửa sổ khác)
//   node scripts/competition-messaging-smoke.mjs <lệnh> ...                  (chạy từ thư mục BE-Jujitsu)
// Lệnh:
//   check                    cổng TCP đang nghe; queue competition.match-finished và .dlq tồn tại, đúng 1 competition đang nghe.
//   find <eventId> <day>     trận chờ đấu, đủ hai góc, có trong lịch đã công bố của ngày đó (đọc qua gateway bằng tài khoản admin).
//   start <matchId> <openId> gửi lệnh bắt đầu trận (S1 match.start) như laptop ở sân.
//   abort <matchId> <openId> gửi lệnh hủy bắt đầu trận (S1 match.abort).
//   show <matchId>           xem trạng thái, kết quả, hai góc của một trận (qua gateway).
//   publish <matchId> <openId> <RED|BLUE>
//                            gửi tin "trận đã xong" (E1) vào queue như sân, chờ competition lấy tin ra.
//   finish <matchId> <openId> <RED|BLUE>
//                            publish rồi chờ trận thành FINISHED đúng góc thắng, kiểm người thắng đã sang trận vòng sau.
//   package <eventId> <day>  lấy gói dữ liệu một ngày (TCP day-package.get) như laptop sân, in từng sàn và vài trận đầu.
// RABBITMQ_URL lấy từ biến môi trường, apps/competition/.env hoặc .env gốc; TCP_HOST, TCP_PORT mặc định 127.0.0.1:4002.
// Tài khoản admin cho `find`, `show`, `finish` lấy từ SEED_SUPER_ADMIN_EMAIL, SEED_SUPER_ADMIN_PASSWORD ở apps/identity/.env.
// (`package` không cần đăng nhập: cổng TCP nội bộ không có guard.)
// Không in giá trị biến môi trường. Mỗi bước in PASS / FAIL / SKIP; có FAIL thì thoát mã 1.
import { existsSync, readFileSync } from 'node:fs';
import amqplib from 'amqplib';
import { ClientProxyFactory, Transport } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';

const ENV_FILES = ['apps/competition/.env', '.env'];
const IDENTITY_ENV_FILE = 'apps/identity/.env';
const API_URL = process.env.API_URL ?? 'http://localhost:3100/api';
const FIND_PRINT_LIMIT = 5;
const PACKAGE_PRINT_LIMIT = 3; // package: số trận đầu in ra mỗi sàn
const MATCH_FINISHED_QUEUE = 'competition.match-finished';
const DEAD_LETTER_QUEUE = `${MATCH_FINISHED_QUEUE}.dlq`;
const TCP_TIMEOUT_MS = 3000;
const CHECK_WAIT_MS = 30_000;
const CHECK_INTERVAL_MS = 2000;
const POLL_INTERVAL_MS = 500; // publish, finish: hỏi lại queue / trận mỗi 0,5 giây
const POLL_TIMEOUT_MS = 10_000; // tối đa 10 giây
const SETTLE_WAIT_MS = 1500; // queue đã trống thì chờ thêm để competition ghi DB xong
const CORNER_VALUES = ['RED', 'BLUE'];
// Kết quả gửi kèm mọi tin E1 của script: giống hệt nhau để tin gửi lại là tin trùng.
const RESULT = { resultType: 'SUBMISSION', finishRound: 2, finishTime: '1:45', description: 'Thử E1 từ script' };
const SHOW_FIELDS = [
  'id',
  'event_id',
  'status',
  'win_corner',
  'result_type',
  'finish_round',
  'finish_time',
  'category_id',
  'round_number',
  'red_registration_id',
  'blue_registration_id',
];

// Đọc KEY=VALUE trong file .env (bỏ dòng chú thích, bỏ ngoặc kép bao quanh).
function readEnvFile(path) {
  if (!existsSync(path)) return {};
  const values = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match) values[match[1]] = match[2].replace(/^"(.*)"$/, '$1');
  }
  return values;
}

// Lấy biến theo thứ tự: biến môi trường → apps/competition/.env → .env gốc → fallback.
function envValue(key, fallback) {
  if (process.env[key]) return process.env[key];
  for (const path of ENV_FILES) {
    const value = readEnvFile(path)[key];
    if (value) return value;
  }
  return fallback;
}

const RABBITMQ_URL = envValue('RABBITMQ_URL');
const TCP_HOST = envValue('TCP_HOST', '127.0.0.1');
const TCP_PORT = Number(envValue('TCP_PORT', '4002'));

function pass(step, text = '') {
  console.log(`PASS ${step} ${text}`.trimEnd());
}

function fail(step, text = '') {
  console.log(`FAIL ${step} ${text}`.trimEnd());
  process.exitCode = 1;
}

function skip(step, text = '') {
  console.log(`SKIP ${step} ${text}`.trimEnd());
}

// Thông báo lỗi đã che RABBITMQ_URL (có mật khẩu).
function safeMessage(error) {
  const message = error instanceof Error ? error.message : String(error);
  return RABBITMQ_URL ? message.split(RABBITMQ_URL).join('<url>') : message;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Gửi một lệnh TCP như scoring. Không bắt lỗi: bên gọi nhận nguyên object { code }, chuỗi (không có handler) hoặc Error.
async function tcpSend(pattern, data) {
  const client = ClientProxyFactory.create({
    transport: Transport.TCP,
    options: { host: TCP_HOST, port: TCP_PORT },
  });
  try {
    await client.connect();
    return await firstValueFrom(client.send(pattern, data).pipe(timeout(TCP_TIMEOUT_MS)));
  } finally {
    client.close();
  }
}

// Cổng TCP sống khi lệnh không có handler trả về chuỗi "There is no matching message handler…".
async function probeTcp() {
  try {
    await tcpSend('ping', {});
    return { ok: false, reason: 'lệnh ping không lẽ có handler' };
  } catch (error) {
    if (typeof error === 'string' && error.includes('no matching')) return { ok: true };
    return { ok: false, reason: safeMessage(error) };
  }
}

// Số tin, số consumer của hai queue E1 trên RabbitMQ.
async function probeQueues() {
  const connection = await amqplib.connect(RABBITMQ_URL);
  try {
    const channel = await connection.createChannel();
    const main = await channel.checkQueue(MATCH_FINISHED_QUEUE);
    const dead = await channel.checkQueue(DEAD_LETTER_QUEUE);
    return { main, dead };
  } finally {
    await connection.close();
  }
}

async function check() {
  const deadline = Date.now() + CHECK_WAIT_MS;
  let tcp = { ok: false, reason: 'chưa thử' };
  let queues = null;
  let queueError = 'chưa thử';
  while (Date.now() < deadline) {
    if (!tcp.ok) tcp = await probeTcp();
    if (!queues) {
      try {
        queues = await probeQueues();
      } catch (error) {
        queueError = safeMessage(error);
      }
    }
    if (tcp.ok && queues) break;
    await sleep(CHECK_INTERVAL_MS);
  }

  if (tcp.ok) pass('tcp', `${TCP_HOST}:${TCP_PORT}`);
  else fail('tcp', tcp.reason);
  if (!queues) {
    fail('queues', queueError);
    return;
  }
  const { main, dead } = queues;
  pass(MATCH_FINISHED_QUEUE, `messages=${main.messageCount} consumers=${main.consumerCount}`);
  if (main.consumerCount !== 1) {
    fail('consumers', `cần đúng 1 competition nghe queue chung, đang có ${main.consumerCount}`);
  }
  pass(DEAD_LETTER_QUEUE, `messages=${dead.messageCount}`);
}

// Gọi API qua gateway bằng tài khoản admin. Lỗi HTTP ném kèm method, đường dẫn, mã và body lỗi để biết sai ở đâu.
async function api(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} → ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

// Đăng nhập admin bằng tài khoản seed của identity; trả access token.
async function loginAdmin() {
  const identityEnv = readEnvFile(IDENTITY_ENV_FILE);
  const email = identityEnv.SEED_SUPER_ADMIN_EMAIL;
  const password = identityEnv.SEED_SUPER_ADMIN_PASSWORD;
  if (!email || !password) throw new Error(`thiếu SEED_SUPER_ADMIN_EMAIL / SEED_SUPER_ADMIN_PASSWORD ở ${IDENTITY_ENV_FILE}`);
  const login = await api('POST', '/identity/admin/auth/login', { email, password });
  return login.access_token;
}

// Tìm trận dùng được để chạy thử S1: chờ đấu, đủ hai góc, có sàn trong lịch đã công bố của ngày `day`.
// In tối đa 5 trận rồi dòng READY <tổng số trận thỏa>.
async function find(eventId, day) {
  if (!eventId || !day) {
    fail('find', 'cách dùng: find <eventId> <day>');
    return;
  }
  const token = await loginAdmin();
  const matches = await api('GET', `/competition/admin/events/${eventId}/matches?published=1`, undefined, token);
  const ready = matches.filter(
    (match) =>
      match.status === 'SCHEDULED' &&
      match.day === Number(day) &&
      match.slot_id !== null &&
      match.red_registration_id !== null &&
      match.blue_registration_id !== null,
  );
  for (const match of ready.slice(0, FIND_PRINT_LIMIT)) {
    console.log(
      `${match.id} #${match.bout} ${match.slot_name} ${match.category_name} ${match.round_label} ${match.red.name} vs ${match.blue.name}`,
    );
  }
  console.log(`READY ${ready.length}`);
  if (ready.length === 0) {
    console.log('Ngày này chưa có trận chờ đấu trong lịch đã công bố: vào FE màn Lịch, công bố ngày rồi chạy lại');
  }
}

// Gửi một lệnh S1 rồi in kết quả dạng JSON. Lỗi (object { code, status }, chuỗi, hoặc Error) cũng in JSON và thoát mã 1.
async function sendOpening(pattern, matchId, openId) {
  if (!matchId || !openId) {
    fail(pattern, `cách dùng: ${pattern === 'match.start' ? 'start' : 'abort'} <matchId> <openId>`);
    return;
  }
  try {
    const reply = await tcpSend(pattern, { matchId: Number(matchId), openId });
    console.log(JSON.stringify(reply));
  } catch (error) {
    const shown = error instanceof Error ? safeMessage(error) : error;
    console.log(JSON.stringify(shown));
    process.exitCode = 1;
  }
}

const start = (matchId, openId) => sendOpening('match.start', matchId, openId);
const abort = (matchId, openId) => sendOpening('match.abort', matchId, openId);

// Đọc một trận qua gateway (route admin, cần token).
const readMatch = (matchId, token) => api('GET', `/competition/admin/matches/${matchId}`, undefined, token);

// Chỉ lấy các trường SHOW_FIELDS của trận để in gọn.
const pickShown = (match) => Object.fromEntries(SHOW_FIELDS.map((field) => [field, match[field]]));

async function show(matchId) {
  if (!matchId) {
    fail('show', 'cách dùng: show <matchId>');
    return;
  }
  const token = await loginAdmin();
  console.log(JSON.stringify(pickShown(await readMatch(matchId, token))));
}

// Gửi tin E1 vào queue y như sân: body { pattern, data } không có id (tin sự kiện), persistent. Chờ RabbitMQ xác nhận đã
// nhận, rồi chờ queue trống (competition đã lấy tin ra) và thêm 1,5 giây cho phần ghi DB. Trả true khi gửi xong.
async function publish(matchId, openId, winCorner) {
  if (!matchId || !openId || !CORNER_VALUES.includes(winCorner)) {
    fail('publish', 'cách dùng: publish <matchId> <openId> <RED|BLUE>');
    return false;
  }
  const data = { matchId: Number(matchId), openId, winCorner, ...RESULT };
  const connection = await amqplib.connect(RABBITMQ_URL);
  try {
    const channel = await connection.createConfirmChannel();
    channel.sendToQueue(
      MATCH_FINISHED_QUEUE,
      Buffer.from(JSON.stringify({ pattern: 'match.finished', data })),
      { persistent: true },
    );
    await channel.waitForConfirms();
    const deadline = Date.now() + POLL_TIMEOUT_MS;
    let waiting = (await channel.checkQueue(MATCH_FINISHED_QUEUE)).messageCount;
    while (waiting > 0 && Date.now() < deadline) {
      await sleep(POLL_INTERVAL_MS);
      waiting = (await channel.checkQueue(MATCH_FINISHED_QUEUE)).messageCount;
    }
    if (waiting > 0) {
      fail('publish', `sau ${POLL_TIMEOUT_MS / 1000} giây queue vẫn còn ${waiting} tin: competition có đang nghe không?`);
      return false;
    }
    await sleep(SETTLE_WAIT_MS);
    pass('publish', `trận ${data.matchId} ${winCorner} openId=${openId}`);
    return true;
  } catch (error) {
    fail('publish', safeMessage(error));
    return false;
  } finally {
    await connection.close();
  }
}

// publish rồi chờ trận thành FINISHED với đúng góc thắng; sau đó kiểm hồ sơ người thắng đã nằm ở một trận vòng sau của
// cùng hạng mục. Hạng mục vòng tròn hoặc trận chung kết không có "trận kế" nên SKIP.
async function finish(matchId, openId, winCorner) {
  if (!(await publish(matchId, openId, winCorner))) return;
  const token = await loginAdmin();
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let match = await readMatch(matchId, token);
  while (!(match.status === 'FINISHED' && match.win_corner === winCorner) && Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    match = await readMatch(matchId, token);
  }
  if (match.status !== 'FINISHED' || match.win_corner !== winCorner) {
    fail('finish', `trận chưa ghi kết quả: ${JSON.stringify(pickShown(match))}`);
    return;
  }
  pass('finish', JSON.stringify(pickShown(match)));

  const winnerId = winCorner === 'RED' ? match.red_registration_id : match.blue_registration_id;
  const all = await api('GET', `/competition/admin/events/${match.event_id}/matches`, undefined, token);
  const later = all.filter(
    (other) => other.category_id === match.category_id && other.round_number > match.round_number,
  );
  if (match.round_robin || later.length === 0) {
    skip('next', 'hạng mục vòng tròn hoặc trận chung kết: không có trận kế');
    return;
  }
  const next = later.find(
    (other) => other.red_registration_id === winnerId || other.blue_registration_id === winnerId,
  );
  if (next) pass('next', `hồ sơ ${winnerId} đã vào trận ${next.id} #${next.bout} ${next.round_label}`);
  else fail('next', `không thấy hồ sơ ${winnerId} ở trận vòng sau của hạng mục ${match.category_id}`);
}

// Gói dữ liệu một ngày qua TCP. Trả gói (để lệnh khác dùng tiếp) hoặc null khi lỗi. In một dòng tổng, mỗi sàn một dòng,
// và tối đa 3 trận đầu mỗi sàn dạng "<id> #<số trận> <vòng> <đỏ> vs <xanh> [<trạng thái>] <số hiệp>x<giây mỗi hiệp>s".
async function dayPackage(eventId, day) {
  if (!eventId || !day) {
    fail('package', 'cách dùng: package <eventId> <day>');
    return null;
  }
  let result;
  try {
    result = await tcpSend('day-package.get', { eventId: Number(eventId), day: Number(day) });
  } catch (error) {
    fail('package', JSON.stringify(error instanceof Error ? safeMessage(error) : error));
    return null;
  }
  const total = result.slots.reduce((sum, slot) => sum + slot.matches.length, 0);
  pass('package', `${result.event_name} ngày ${result.day} (${result.date}), ${result.slots.length} sàn, ${total} trận`);
  for (const slot of result.slots) {
    console.log(`  ${slot.name} ${slot.start_time} started=${slot.started} ${slot.matches.length} trận`);
    for (const match of slot.matches.slice(0, PACKAGE_PRINT_LIMIT)) {
      console.log(
        `    ${match.id} #${match.bout} ${match.round_label} ${match.red.name} vs ${match.blue.name} [${match.status}] ${match.round_count}x${match.round_seconds}s`,
      );
    }
  }
  return result;
}

const COMMANDS = { check, find, start, abort, show, publish, finish, package: dayPackage };

async function main() {
  const [name, ...args] = process.argv.slice(2);
  const command = COMMANDS[name];
  if (!command) {
    console.log(`Lệnh: ${Object.keys(COMMANDS).join(', ')}`);
    process.exitCode = 1;
    return;
  }
  if (!RABBITMQ_URL) {
    fail('env', 'thiếu RABBITMQ_URL (đặt ở BE-Jujitsu/.env)');
    return;
  }
  await command(...args);
}

main().catch((error) => {
  fail('script', safeMessage(error));
});
