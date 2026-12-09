// Đóng vai laptop sân: chỉ gọi HTTP qua gateway. Chạy từ thư mục BE-Jujitsu khi các service đã sẵn sàng.
// Chạy không tham số để xem danh sách lệnh. Ví dụ: node scripts/scoring-venue-smoke.mjs find 11 1
// CẢNH BÁO: demo chốt kết quả thật một trận, không quay lại được. Chỉ chọn giải/ngày đã thống nhất.
// API_URL mặc định http://localhost:3100/api; khóa lấy từ VENUE_API_KEY → VENUE_KEY_FILE (.env) → apps/scoring/.env.
// Các lệnh đọc API admin dùng SEED_SUPER_ADMIN_EMAIL và SEED_SUPER_ADMIN_PASSWORD ở apps/identity/.env.
import { existsSync, readFileSync } from 'node:fs';

const API_URL = process.env.API_URL ?? 'http://localhost:3100/api';
const SCORING_ENV_FILE = 'apps/scoring/.env';
const IDENTITY_ENV_FILE = 'apps/identity/.env';
const RETRY_LIMIT = 3; // 1 lần gửi đầu + tối đa 3 lần gửi lại đúng lệnh
const RETRY_DELAY_MS = 2000;
const REQUEST_TIMEOUT_MS = 12_000; // gateway tự trả 504 sau 10 giây; cho thêm thời gian để đọc lỗi đó
const FINISH_WAIT_MS = 10_000;
const FINISH_POLL_MS = 500;
const BROKER_LIMIT_MS = 6000;
const DEMO_PAUSE_MS = 20_000;
const RESEND_SETTLE_MS = 3000;
const PACKAGE_PRINT_LIMIT = 3;
const FIND_PRINT_LIMIT = 5;
const CORNERS = ['RED', 'BLUE'];
const RESULT = {
  resultType: 'SUBMISSION',
  finishRound: 2,
  finishTime: '1:45',
  description: 'Thử E1 từ script',
};

function cornerSheet(plus_2point, takedown, striking, winning) {
  return {
    out_of_bound: 0,
    minus_point: 0,
    plus_2point,
    takedown,
    striking,
    finishes: 0,
    warning: 0,
    technical: plus_2point * 2 + takedown + striking,
    winning,
  };
}

const SHEETS = [1, 2, 3].map((number) => ({
  seat: `J${number}`,
  name: `Giám định ${number}`,
  skipped: false,
  red: cornerSheet(1, 1, number, 10),
  blue: cornerSheet(0, 1, number, 9),
}));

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

function pass(step, text = '') {
  console.log(`PASS ${step} ${text}`.trimEnd());
  return true;
}

function fail(step, text = '') {
  console.log(`FAIL ${step} ${text}`.trimEnd());
  process.exitCode = 1;
  return false;
}

function skip(step, text) {
  console.log(`SKIP ${step} ${text}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errorCode = ({ body }) => body?.code ?? '-';
const responseLabel = (response) =>
  response.error ?? `HTTP ${response.status} code=${errorCode(response)}`;

// Không in body lỗi từ server: body có thể lặp lại dữ liệu đăng nhập hoặc header.
async function request(method, path, body, headers, timeoutMs) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers:
      body === undefined
        ? headers
        : { ...headers, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error', // không chuyển tiếp khóa sân/token tới host khác
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  try {
    return { status: response.status, body: text ? JSON.parse(text) : null };
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    // Proxy có thể trả lỗi HTML; giữ mã HTTP để vẫn thử lại được 503/504.
    return { status: response.status, body: null };
  }
}

// Lỗi HTTP không ném: trả status và body để từng bước đối chiếu code của kênh V.
async function venue(
  method,
  path,
  body,
  { key, retries = RETRY_LIMIT, timeoutMs = REQUEST_TIMEOUT_MS },
) {
  const headers = key ? { 'x-venue-key': key } : {};
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await request(
        method,
        `/scoring/venue${path}`,
        body,
        headers,
        timeoutMs,
      );
    } catch (error) {
      const message = error.message;
      return {
        status: 0,
        body: null,
        error: key ? message.replaceAll(key, '[redacted]') : message,
      };
    }
    if (
      attempt === retries ||
      (response.status !== 503 && response.status !== 504)
    )
      return response;
    await sleep(RETRY_DELAY_MS);
  }
}

async function api(method, path, body, token, timeoutMs = REQUEST_TIMEOUT_MS) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await request(method, path, body, headers, timeoutMs).catch(
    (error) => {
      throw new Error(
        token ? error.message.replaceAll(token, '[redacted]') : error.message,
      );
    },
  );
  if (response.status < 200 || response.status >= 300 || response.body === null)
    throw new Error(`${method} ${path} → ${responseLabel(response)}`);
  return response.body;
}

async function loginAdmin() {
  const { SEED_SUPER_ADMIN_EMAIL: email, SEED_SUPER_ADMIN_PASSWORD: password } =
    readEnvFile(IDENTITY_ENV_FILE);
  if (!email || !password)
    throw new Error(
      `thiếu SEED_SUPER_ADMIN_EMAIL / SEED_SUPER_ADMIN_PASSWORD ở ${IDENTITY_ENV_FILE}`,
    );
  const login = await api('POST', '/identity/admin/auth/login', {
    email,
    password,
  });
  if (!login.access_token)
    throw new Error('đăng nhập admin không trả access_token');
  return login.access_token;
}

function loadVenueKey() {
  const keyFile = process.env.VENUE_KEY_FILE;
  return (
    process.env.VENUE_API_KEY ||
    (keyFile && readEnvFile(keyFile).VENUE_API_KEY) ||
    readEnvFile(SCORING_ENV_FILE).VENUE_API_KEY
  );
}

const readMatch = (id, token, timeoutMs) =>
  api('GET', `/competition/admin/matches/${id}`, undefined, token, timeoutMs);
const readEventMatches = (eventId, token) =>
  api('GET', `/competition/admin/events/${eventId}/matches`, undefined, token);
const readScores = (eventId, bout, token) =>
  api(
    'GET',
    `/scoring/admin/events/${eventId}/scores?bout=${bout}`,
    undefined,
    token,
  );

function describeMatch(match) {
  const openId = match.open_id == null ? '' : ` open_id=${match.open_id}`;
  return `status=${match.status} win_corner=${match.win_corner ?? '-'}${openId}`;
}

const describeScores = (scores) =>
  `state=${scores.state} source=${scores.source ?? '-'} rounds=${scores.rounds?.length ?? 0}`;
const finishedWith = (match, corner) =>
  match.status === 'FINISHED' && match.win_corner === corner;

async function auth() {
  const response = await venue(
    'GET',
    '/day-package?eventId=1&day=1',
    undefined,
    { key: null },
  );
  return checkResponse('auth', response, 401, 'VENUE_KEY_INVALID');
}

async function dayPackage(key, eventId, day, print = false) {
  const response = await venue(
    'GET',
    `/day-package?eventId=${eventId}&day=${day}`,
    undefined,
    { key },
  );
  if (response.status !== 200 || !response.body) {
    fail('package', responseLabel(response));
    return null;
  }
  const result = response.body;
  if (print) {
    const total = result.slots.reduce(
      (sum, slot) => sum + slot.matches.length,
      0,
    );
    pass(
      'package',
      `${result.event_name} ngày ${result.day}, ${result.slots.length} sàn, ${total} trận`,
    );
    for (const slot of result.slots) {
      console.log(
        `  ${slot.name} ${slot.start_time} started=${slot.started} ${slot.matches.length} trận`,
      );
      for (const match of slot.matches.slice(0, PACKAGE_PRINT_LIMIT)) {
        console.log(
          `    ${match.id} #${match.bout} ${match.round_label} ${match.red.name} vs ${match.blue.name} [${match.status}]`,
        );
      }
    }
  }
  return result;
}

const packageMatches = (result) => result.slots.flatMap((slot) => slot.matches);
const readyMatch = (match) =>
  match.status === 'SCHEDULED' && match.red.known && match.blue.known;

// Trận vòng tròn không đẩy VĐV sang trận khác; cùng hạng mục phải có vòng lớn hơn mới là ứng viên KO.
const isLaterKnockout = (match, other) =>
  !match.round_robin &&
  other.category_id === match.category_id &&
  other.round_number > match.round_number;

function isKoMatch(id, all) {
  const match = all.find((candidate) => candidate.id === id);
  return (
    match !== undefined && all.some((other) => isLaterKnockout(match, other))
  );
}

async function find(key, eventId, day) {
  const result = await dayPackage(key, eventId, day);
  if (!result) return;
  const ready = packageMatches(result).filter(readyMatch);
  console.log(`READY ${ready.length}`);
  if (ready.length === 0) {
    skip(
      'find',
      'ngày không còn trận chờ đấu đủ hai góc trong lịch đã công bố',
    );
    return;
  }
  const all = await readEventMatches(eventId, await loginAdmin());
  for (const match of ready.slice(0, FIND_PRINT_LIMIT)) {
    const ko = isKoMatch(match.id, all);
    console.log(
      `${match.id} #${match.bout} ${match.category_name} ${match.round_label}${ko ? ' KO' : ''}`,
    );
  }
}

const snapshotSide = ({ name, club }) => ({ name, club });
const snapshot = (eventId, match) => ({
  eventId,
  bout: match.bout,
  category: match.category_name,
  round: match.round_label,
  red: snapshotSide(match.red),
  blue: snapshotSide(match.blue),
});

const sendOpen = (key, id, openId, match) =>
  venue('POST', `/matches/${id}/open`, { openId, match }, { key });
const sendRound = (key, id, openId, round) =>
  venue(
    'PUT',
    `/matches/${id}/rounds/${round}`,
    { openId, judges: SHEETS },
    { key },
  );
const sendFinish = (key, id, openId, winCorner, match, options) =>
  venue(
    'POST',
    `/matches/${id}/finish`,
    { openId, winCorner, ...RESULT, match },
    { key, ...options },
  );

function checkResponse(step, response, status = 200, code) {
  const matched =
    response.status === status &&
    (code === undefined || errorCode(response) === code);
  return (matched ? pass : fail)(step, responseLabel(response));
}

async function matchCommand(step, key, eventId, day, id, openId, extra) {
  const result = await dayPackage(key, eventId, day);
  if (!result) return;
  const picked = packageMatches(result).find((match) => match.id === id);
  if (!picked)
    return fail(
      step,
      `không có trận ${id} trong gói giải ${eventId} ngày ${day}`,
    );

  if (step === 'round')
    return checkResponse(step, await sendRound(key, id, openId, extra));
  const match = snapshot(eventId, picked);
  if (step === 'open')
    return checkResponse(step, await sendOpen(key, id, openId, match));
  if (step === 'finish')
    return checkResponse(step, await sendFinish(key, id, openId, extra, match));

  // Gói ngày đã lấy xong; chỉ đo một lần POST finish, không tính thời gian lấy gói hay retry.
  const start = performance.now();
  const response = await sendFinish(key, id, openId, 'RED', match, {
    retries: 0,
    timeoutMs: BROKER_LIMIT_MS,
  });
  const elapsed = performance.now() - start;
  const brokerUnavailableInTime =
    response.status === 503 &&
    errorCode(response) === 'BROKER_UNAVAILABLE' &&
    elapsed <= BROKER_LIMIT_MS;
  return (brokerUnavailableInTime ? pass : fail)(
    step,
    `${responseLabel(response)} ${Math.round(elapsed)}ms`,
  );
}

async function abort(key, id, openId) {
  return checkResponse(
    'abort',
    await venue('POST', `/matches/${id}/abort`, { openId }, { key }),
  );
}

async function lookup(_key, eventId, bout) {
  const scores = await readScores(eventId, bout, await loginAdmin());
  return pass('lookup', describeScores(scores));
}

async function show(_key, id, flag, expected) {
  const match = await readMatch(id, await loginAdmin());
  const [status, corner] = expected?.split(':') ?? [];
  const matches =
    flag === undefined ||
    (match.status === status && match.win_corner === corner);
  return matches
    ? pass('show', describeMatch(match))
    : fail('show', `cần ${expected}, nhận ${describeMatch(match)}`);
}

async function waitFinished(id, token, corner) {
  const deadline = performance.now() + FINISH_WAIT_MS;
  let lastMatch;
  for (
    let remaining = deadline - performance.now();
    remaining > 0;
    remaining = deadline - performance.now()
  ) {
    lastMatch = await readMatch(id, token, Math.ceil(remaining));
    if (finishedWith(lastMatch, corner)) return lastMatch;
    await sleep(
      Math.min(FINISH_POLL_MS, Math.max(0, deadline - performance.now())),
    );
  }
  return lastMatch;
}

async function demo(key, eventId, day, id) {
  if (!(await auth())) return;
  const result = await dayPackage(key, eventId, day, true);
  if (!result) return;
  const token = await loginAdmin();
  const all = await readEventMatches(eventId, token);
  const matches = packageMatches(result);
  // Ưu tiên trận KO có vòng sau (kiểm được người thắng đi tiếp); hết trận KO thì lấy trận chờ đấu đủ hai góc bất kỳ
  // (chung kết, vòng tròn), khi đó bước `next` in SKIP.
  const picked =
    id === undefined
      ? (matches.find(
          (match) => readyMatch(match) && isKoMatch(match.id, all),
        ) ?? matches.find(readyMatch))
      : matches.find((match) => match.id === id);
  if (!picked)
    return fail(
      'pick',
      id === undefined
        ? 'không có trận chờ đấu đủ hai góc'
        : `không có trận ${id} trong gói ngày`,
    );
  if (
    id !== undefined &&
    picked.status !== 'FINISHED' &&
    (!picked.red.known || !picked.blue.known)
  )
    return fail('pick', `trận ${picked.id} chưa đủ hai góc`);
  const hasNextRound = isKoMatch(picked.id, all);
  console.log(`DEMO bout=${picked.bout} matchId=${picked.id}`);

  const matchId = picked.id;
  const match = snapshot(eventId, picked);
  const now = Date.now();
  const first = `demo-${now}-a`;
  const second = `demo-${now}-b`;
  if (!checkResponse('open', await sendOpen(key, matchId, first, match)))
    return;
  const fighting = await readMatch(matchId, token);
  if (fighting.status !== 'FIGHTING')
    return fail('fighting', describeMatch(fighting));
  pass('fighting', describeMatch(fighting));
  await sleep(DEMO_PAUSE_MS);

  if (!checkResponse('round-a-1', await sendRound(key, matchId, first, 1)))
    return;
  if (!checkResponse('reopen', await sendOpen(key, matchId, second, match)))
    return;
  const cleared = await readScores(eventId, picked.bout, token);
  if (cleared.state !== 'nopoints')
    return fail('reopen-cleared', describeScores(cleared));
  pass('reopen-cleared', describeScores(cleared));
  if (
    !checkResponse(
      'stale',
      await sendRound(key, matchId, first, 1),
      409,
      'STALE_OPEN_ID',
    )
  )
    return;

  for (const round of [1, 2]) {
    if (
      !checkResponse(
        `round-b-${round}`,
        await sendRound(key, matchId, second, round),
      )
    )
      return;
  }
  const live = await readScores(eventId, picked.bout, token);
  if (
    live.state !== 'ok' ||
    live.source !== 'live' ||
    live.rounds?.length !== 2
  )
    return fail('lookup-live', describeScores(live));
  pass('lookup-live', describeScores(live));

  const response = await sendFinish(key, matchId, second, 'RED', match);
  if (response.status !== 200) return fail('finish', responseLabel(response));
  const finished = await waitFinished(matchId, token, 'RED');
  if (!finished || !finishedWith(finished, 'RED'))
    return fail(
      'finish',
      finished
        ? describeMatch(finished)
        : 'không đọc được trạng thái trong 10 giây',
    );
  pass('finish', describeMatch(finished));

  // Đọc lại bracket sau khi E1 ghi kết quả: trận có vòng sau thì người thắng phải đi tiếp. Chung kết và vòng tròn không
  // đẩy ai đi đâu nên SKIP.
  if (!hasNextRound) {
    skip(
      'next',
      `trận ${matchId} không có vòng sau (chung kết hoặc vòng tròn)`,
    );
  } else {
    const winnerId = finished.red_registration_id;
    const updated = await readEventMatches(eventId, token);
    const next =
      winnerId != null &&
      updated.find(
        (other) =>
          isLaterKnockout(finished, other) &&
          (other.red_registration_id === winnerId ||
            other.blue_registration_id === winnerId),
      );
    if (!next)
      return fail(
        'next',
        `không thấy hồ sơ ${winnerId} ở vòng sau cùng hạng mục`,
      );
    pass(
      'next',
      `hồ sơ ${winnerId} đã vào trận ${next.id} #${next.bout} ${next.round_label}`,
    );
  }

  if (
    !checkResponse(
      'resend',
      await sendFinish(key, matchId, second, 'RED', match),
    )
  )
    return;
  if (
    !checkResponse(
      'changed-result-rejected',
      await sendFinish(key, matchId, second, 'BLUE', match),
      409,
      'RESULT_ALREADY_RECORDED',
    )
  )
    return;
  await sleep(RESEND_SETTLE_MS);
  const unchanged = await readMatch(matchId, token);
  if (!finishedWith(unchanged, 'RED'))
    return fail('resend-unchanged', describeMatch(unchanged));
  pass('resend-unchanged', describeMatch(unchanged));
  const archive = await readScores(eventId, picked.bout, token);
  return archive.state === 'ok' && archive.source === 'archive'
    ? pass('lookup-archive', describeScores(archive))
    : fail('lookup-archive', describeScores(archive));
}

// Cùng bảng cho help và kiểm tham số, để gõ thiếu tham số không bao giờ gửi lệnh ghi.
const COMMANDS = {
  auth: [[], auth],
  package: [['eventId', 'day'], (...args) => dayPackage(...args, true)],
  find: [['eventId', 'day'], find],
  open: [
    ['eventId', 'day', 'matchId', 'openId'],
    (...args) => matchCommand('open', ...args),
  ],
  round: [
    ['eventId', 'day', 'matchId', 'openId', 'round'],
    (...args) => matchCommand('round', ...args),
  ],
  finish: [
    ['eventId', 'day', 'matchId', 'openId', 'RED|BLUE'],
    (...args) => matchCommand('finish', ...args),
  ],
  abort: [['matchId', 'openId'], abort],
  lookup: [['eventId', 'bout'], lookup],
  show: [['matchId'], show, ['--expect', 'STATUS:RED|BLUE']],
  broker: [
    ['eventId', 'day', 'matchId', 'openId'],
    (...args) => matchCommand('broker', ...args),
  ],
  demo: [['eventId', 'day'], demo, ['matchId']],
};
const NUMBER_PARAMS = ['eventId', 'day', 'matchId', 'round', 'bout'];
const usage = (name, [required, , optional]) =>
  [
    name,
    ...required.map((arg) => `<${arg}>`),
    ...(optional ? [`[${optional.join(' ')}]`] : []),
  ].join(' ');

async function main() {
  const [name, ...args] = process.argv.slice(2);
  if (!name || name === '--help' || !Object.hasOwn(COMMANDS, name)) {
    console.log('Cách dùng: node scripts/scoring-venue-smoke.mjs <lệnh> ...');
    for (const [command, spec] of Object.entries(COMMANDS))
      console.log(`  ${usage(command, spec)}`);
    console.log('CẢNH BÁO: demo chốt kết quả thật. Ví dụ đọc lịch: find 11 1');
    if (name && name !== '--help') fail('usage', `lệnh không hợp lệ: ${name}`);
    return;
  }

  const spec = COMMANDS[name];
  const [required, run, optional] = spec;
  if (
    args.length !== required.length &&
    args.length !== required.length + (optional?.length ?? 0)
  )
    return fail('usage', usage(name, spec));
  const params = args.map((arg, index) => {
    const label = required[index] ?? optional[index - required.length];
    if (NUMBER_PARAMS.includes(label)) {
      const number = Number(arg);
      return /^\d+$/.test(arg) && Number.isSafeInteger(number) && number > 0
        ? number
        : null;
    }
    if (label === 'RED|BLUE') return CORNERS.includes(arg) ? arg : null;
    if (label === '--expect') return arg === label ? arg : null;
    if (label === 'STATUS:RED|BLUE')
      return /^[A-Z]+:(RED|BLUE)$/.test(arg) ? arg : null;
    return arg ? arg : null;
  });
  if (params.includes(null)) return fail('usage', usage(name, spec));

  let key;
  if (!['auth', 'show', 'lookup'].includes(name)) {
    key = loadVenueKey();
    if (!key)
      return fail(
        'env',
        `thiếu VENUE_API_KEY (biến môi trường, VENUE_KEY_FILE hoặc ${SCORING_ENV_FILE})`,
      );
  }
  await run(key, ...params);
}

main().catch((error) => {
  fail('script', error.message);
});
