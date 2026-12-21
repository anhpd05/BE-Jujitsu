// Chế độ "sau" của S1: dùng CompetitionClient THẬT của scoring (S1_TIMEOUT_MS = 3 s, toHttpError, circuit breaker bật mặc định
// như trên VPS: 5 lỗi 503/504 liên tiếp thì mở mạch 10 s, trả ngay 503 COMPETITION_CIRCUIT_OPEN), gửi đều 5 lệnh/giây.
// Không đi qua tầng HTTP của scoring (không Mongo trong thử nghiệm cục bộ): ghi status = HttpException.getStatus(),
// code = message, đúng thứ ServiceExceptionFilter sẽ đưa vào thân JSON.
import 'reflect-metadata';
import { appendFileSync } from 'node:fs';
import { ClientProxyFactory, Transport } from '@nestjs/microservices';
import { CompetitionClient } from '../../../apps/scoring/src/features/matches/competition.client';

const out = process.env.OUT_FILE as string;
const write = (r: object) => appendFileSync(out, JSON.stringify(r) + '\n');
const tcp = ClientProxyFactory.create({
  transport: Transport.TCP,
  options: { host: '127.0.0.1', port: Number(process.env.UP_PORT) },
});
const client = new CompetitionClient(tcp as never, {} as never);
let seq = 0;
setInterval(
  () => {
    const id = `w-${seq++}`;
    const ts = Date.now();
    write({ ev: 'sent', id, path: 's1', mode: 'after', ts });
    client.dayPackage({ eventId: 1, day: 1 }).then(
      () =>
        write({
          ev: 'done',
          id,
          path: 's1',
          mode: 'after',
          ts,
          td: Date.now(),
          status: 200,
        }),
      (e: { getStatus?: () => number; message?: string }) =>
        write({
          ev: 'done',
          id,
          path: 's1',
          mode: 'after',
          ts,
          td: Date.now(),
          status: e.getStatus?.() ?? 0,
          code: e.message,
        }),
    );
  },
  1000 / Number(process.env.RATE ?? 5),
);
process.on('SIGTERM', () => process.exit(0));
