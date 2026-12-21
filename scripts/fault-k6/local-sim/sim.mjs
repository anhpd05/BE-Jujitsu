// Một lượt đo cục bộ, KHÔNG cần Docker, Mongo, Postgres: dùng gateway thật (apps/gateway/dist/main.js, cần `nx build gateway`),
// CompetitionClient thật của scoring, s1-probe.mjs thật, và upstream giả đóng vai competition.
// Một lượt đo cục bộ. node sim.mjs <stop|pause> <http|s1> <before|after> <run> <portBase> <outRoot>
// Upstream giả đóng vai competition: stop = đóng cổng (ECONNREFUSED), pause = vẫn nhận kết nối nhưng giữ request không trả lời
// (đúng cái người gọi thấy khi docker pause), unpause = trả lời các request đã giữ.
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [fault, kind, mode, runNo, baseArg, outRoot] = process.argv.slice(2);
const UP = Number(baseArg),
  GW = UP + 1,
  RATE = 5;
const PRE = Number(process.env.PRE_S ?? 30) * 1000,
  FAULT = Number(process.env.FAULT_S ?? 30) * 1000,
  POST = Number(process.env.POST_S ?? 30) * 1000;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..'); // BE-Jujitsu
const dir = path.join(outRoot, `${fault}-${kind}-${mode}-r${runNo}`);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const reqFile = path.join(dir, 'requests.jsonl');
fs.writeFileSync(reqFile, '');
fs.writeFileSync(
  path.join(dir, 'meta.json'),
  JSON.stringify({
    fault,
    path: kind,
    mode,
    run: Number(runNo),
    rate: RATE,
    preS: PRE / 1000,
    faultS: FAULT / 1000,
    postS: POST / 1000,
    env: 'local-sim',
  }),
);
const ev = (name) =>
  fs.appendFileSync(
    path.join(dir, 'events.jsonl'),
    JSON.stringify({ ev: name, ts: Date.now() }) + '\n',
  );
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const write = (r) => fs.appendFileSync(reqFile, JSON.stringify(r) + '\n');

// ── upstream giả ──
let state = 'normal',
  server,
  held = [];
const sockets = new Set();
const track = (s) => {
  sockets.add(s);
  s.on('close', () => sockets.delete(s));
  s.on('error', () => {});
};
const body = JSON.stringify([{ id: 1, name: 'Giải demo' }]);
const httpReply = (res) => {
  try {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(body);
  } catch {}
};
const tcpReply = (sock, msg) => {
  const b = JSON.stringify({
    id: msg.id,
    response: { eventId: 1, day: 1, matches: [] },
    isDisposed: true,
  });
  try {
    sock.write(`${Buffer.byteLength(b)}#${b}`);
  } catch {}
};
function makeServer() {
  if (kind === 'http') {
    server = http.createServer((req, res) =>
      state === 'paused' ? held.push(res) : httpReply(res),
    );
    server.on('connection', track);
  } else {
    server = net.createServer((sock) => {
      track(sock);
      let buf = '';
      sock.on('data', (d) => {
        buf += d;
        for (;;) {
          const i = buf.indexOf('#');
          if (i < 0) break;
          const len = parseInt(buf.slice(0, i), 10);
          if (buf.length < i + 1 + len) break;
          const msg = JSON.parse(buf.slice(i + 1, i + 1 + len));
          buf = buf.slice(i + 1 + len);
          state === 'paused' ? held.push([sock, msg]) : tcpReply(sock, msg);
        }
      });
    });
  }
  return new Promise((ok) => server.listen(UP, '127.0.0.1', ok));
}
const injectFn = {
  stop: () => {
    state = 'stopped';
    server.close();
    sockets.forEach((s) => s.destroy());
    held = [];
  },
  pause: () => {
    state = 'paused';
  },
};
const recoverFn = {
  stop: async () => {
    state = 'normal';
    await makeServer();
  },
  pause: () => {
    state = 'normal';
    const h = held;
    held = [];
    h.forEach((x) => (kind === 'http' ? httpReply(x) : tcpReply(x[0], x[1])));
  },
};
const upstreamHealthy = () =>
  new Promise((ok) => {
    if (kind === 'http')
      http
        .get(`http://127.0.0.1:${UP}/api/competition/public/events`, (r) => {
          r.resume();
          ok(r.statusCode === 200);
        })
        .on('error', () => ok(false))
        .setTimeout(2000, function () {
          this.destroy();
          ok(false);
        });
    else {
      const s = net.connect(UP, '127.0.0.1');
      s.on('connect', () => {
        s.destroy();
        ok(true);
      });
      s.on('error', () => ok(false));
    }
  });

// ── tiến trình phụ: gateway thật, probe thật, worker S1 thật ──
const children = [];
const spawnChild = (cmd, args, env, logName) => {
  const log = fs.openSync(path.join(dir, logName), 'w');
  const c = spawn(cmd, args, {
    cwd: REPO,
    env: { ...process.env, ...env },
    stdio: ['ignore', log, log],
    shell: false,
  });
  children.push(c);
  return c;
};
async function waitFor(fn, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(250);
  }
  throw new Error(`quá giờ chờ: ${what}`);
}

// ── tải HTTP (trong tiến trình này) ──
let seq = 0,
  timer;
function httpLoad() {
  const url = `http://127.0.0.1:${mode === 'before' ? UP : GW}/api/competition/public/events`;
  const timeout = mode === 'before' ? 120000 : 30000;
  timer = setInterval(() => {
    const id = `h-${seq++}`,
      ts = Date.now();
    write({ ev: 'sent', id, path: 'http', mode, ts });
    fetch(url, { signal: AbortSignal.timeout(timeout) }).then(
      async (r) => {
        let extra = {};
        if (r.status >= 400) {
          try {
            const b = await r.json();
            extra = { code: b.code, rid: b.requestId, svc: b.service };
          } catch {}
        } else await r.arrayBuffer();
        write({
          ev: 'done',
          id,
          path: 'http',
          mode,
          ts,
          td: Date.now(),
          status: r.status,
          ...extra,
        });
      },
      (e) =>
        write({
          ev: 'done',
          id,
          path: 'http',
          mode,
          ts,
          td: Date.now(),
          status: 0,
          errCode: e.cause?.code ?? e.name,
          err: String(e.message),
        }),
    );
  }, 1000 / RATE);
}

let code = 0;
try {
  await makeServer();
  if (kind === 'http' && mode === 'after') {
    const dummy = 'http://127.0.0.1:9';
    spawnChild(
      'node',
      ['apps/gateway/dist/main.js'],
      {
        PORT: String(GW),
        IDENTITY_URL: dummy,
        COMMERCE_URL: dummy,
        SCORING_URL: dummy,
        COMPETITION_URL: `http://127.0.0.1:${UP}`,
        JWKS_URL: `${dummy}/jwks.json`,
        CORS_ORIGINS: 'http://localhost:3000',
        TRUST_PROXY_HOPS: '0',
        NODE_ENV: 'production',
      },
      'gateway.log',
    );
    await waitFor(
      () =>
        fetch(`http://127.0.0.1:${GW}/api/health`).then(
          (r) => r.ok,
          () => false,
        ),
      30000,
      'gateway khởi động',
    );
  }
  ev('load_start');
  if (kind === 'http') httpLoad();
  else if (mode === 'before')
    spawnChild(
      'node',
      ['scripts/fault-k6/s1-probe.mjs'],
      {
        COMPETITION_TCP_HOST: '127.0.0.1',
        COMPETITION_TCP_PORT: String(UP),
        RATE: String(RATE),
        DURATION_S: '900',
        EVENT_ID: '1',
        DAY: '1',
        OUT_FILE: reqFile,
      },
      'load.log',
    );
  else
    spawnChild(
      'node',
      [
        'node_modules/ts-node/dist/bin.js',
        '--transpile-only',
        '--skip-project',
        '-O',
        '{"module":"node16","moduleResolution":"node16","target":"es2022","experimentalDecorators":true,"emitDecoratorMetadata":true,"esModuleInterop":true}',
        path.join(HERE, 's1-after-worker.ts'),
      ],
      {
        OUT_FILE: reqFile,
        UP_PORT: String(UP),
        RATE: String(RATE),
        NODE_PATH: `${REPO}/node_modules`,
      },
      'load.log',
    );
  await waitFor(() => fs.statSync(reqFile).size > 0, 60000, 'tải bắt đầu chảy');
  await sleep(PRE);
  if (!fs.readFileSync(reqFile, 'utf8').includes('"status":200'))
    throw new Error('trước lỗi chưa có request nào trả 200: không gây lỗi');
  ev('fault_cmd');
  await injectFn[fault]();
  ev('fault_start');
  await sleep(FAULT);
  ev('recover');
  await recoverFn[fault]();
  await waitFor(upstreamHealthy, 60000, 'upstream khỏe lại');
  ev('healthy');
  await sleep(POST);
  ev('load_end');
  fs.writeFileSync(path.join(dir, '.complete'), '');
} catch (e) {
  console.error(`LỖI ${dir}: ${e.message}`);
  code = 1;
}
clearInterval(timer);
await sleep(500);
children.forEach((c) => c.kill());
server?.close();
sockets.forEach((s) => s.destroy());
process.exit(code);
