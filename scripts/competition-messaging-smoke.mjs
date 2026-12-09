// Đóng vai scoring để kiểm competition qua TCP (S1, gói ngày) và RabbitMQ (E1), dùng cho chạy thử và demo.
//   npx nx run-many -t serve -p identity gateway competition --watch=false   (cửa sổ khác)
//   node scripts/competition-messaging-smoke.mjs <lệnh> ...                  (chạy từ thư mục BE-Jujitsu)
// Lệnh:
//   check   cổng TCP đang nghe; queue competition.match-finished và .dlq tồn tại, đúng 1 competition đang nghe.
// RABBITMQ_URL lấy từ biến môi trường, apps/competition/.env hoặc .env gốc; TCP_HOST, TCP_PORT mặc định 127.0.0.1:4002.
// Không in giá trị biến môi trường. Mỗi bước in PASS / FAIL / SKIP; có FAIL thì thoát mã 1.
import { existsSync, readFileSync } from 'node:fs';
import amqplib from 'amqplib';
import { ClientProxyFactory, Transport } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';

const ENV_FILES = ['apps/competition/.env', '.env'];
const MATCH_FINISHED_QUEUE = 'competition.match-finished';
const DEAD_LETTER_QUEUE = `${MATCH_FINISHED_QUEUE}.dlq`;
const TCP_TIMEOUT_MS = 3000;
const CHECK_WAIT_MS = 30_000;
const CHECK_INTERVAL_MS = 2000;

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

const COMMANDS = { check };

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
