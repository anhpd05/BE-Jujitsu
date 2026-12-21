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
