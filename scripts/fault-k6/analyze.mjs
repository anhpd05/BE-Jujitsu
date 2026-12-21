#!/usr/bin/env node
// Đọc results/<fault>-<path>-<mode>-r<N>/ do run.sh sinh ra, tính chỉ số cho chương "Độ tin cậy và xử lý lỗi",
// xuất bảng markdown và hình dòng thời gian (SVG). Không cần thư viện ngoài; chạy được trên máy cá nhân sau khi
// chép thư mục results/ từ VPS về.
//
//   node analyze.mjs [thư-mục-results] [--md file.md] [--img thư-mục-ảnh]
//   mặc định: results/, --md results/summary.md, --img ../../Docs/images
//
// Chỉ số (tính trên request GỬI trong cửa sổ [fault_start, recover - grace)):
//   grace (mặc định 10 giây, --grace) loại những request gửi quá sát lúc khôi phục: gateway cần tới 10 giây mới trả 504,
//   nên request gửi ở giây 25 của lỗi 30 giây được trả lời SAU khôi phục dù không hề treo. Cùng grace cho mọi ô.
//   1. % đã có kết quả (phản hồi HTTP hoặc lỗi mạng tức thì) trước lúc khôi phục
//   2. thời gian chờ tới kết quả: p50, p95 (mọi request đã hoàn tất, kể cả hoàn tất sau khôi phục)
//   3. số request còn treo lúc khôi phục
//   4. % lỗi có thân JSON rõ ràng (có `code`) so với lỗi thô (lỗi mạng, HTTP không có `code`) và treo
//   5. thời gian từ lúc khôi phục tới request MỚI (gửi sau khôi phục) thành công đầu tiên
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// ── Đọc dữ liệu ──

// Một dòng của k6 --console-output có dạng: time="…" level=info msg="{\"ev\":…}" source=console
// Probe ghi JSON trần. Hàm này nhận cả hai.
export function parseLine(line) {
  const text = line.trim();
  if (!text) return null;
  let json = null;
  if (text.startsWith('{')) json = text;
  else {
    const m = text.match(/msg=("(?:[^"\\]|\\.)*")/);
    if (m) {
      try {
        json = JSON.parse(m[1]);
      } catch {
        return null;
      }
    }
  }
  if (!json || json[0] !== '{') return null;
  try {
    const rec = JSON.parse(json);
    return rec && rec.ev ? rec : null;
  } catch {
    return null;
  }
}

// Gộp dòng sent và done của cùng một request. Request không có dòng done = chưa bao giờ có kết quả.
export function loadRequests(file) {
  const byId = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const rec = parseLine(line);
    if (!rec || (rec.ev !== 'sent' && rec.ev !== 'done')) continue;
    const prev = byId.get(rec.id) ?? {};
    const { ev, ...rest } = rec;
    byId.set(rec.id, { ...prev, ...rest });
  }
  return [...byId.values()].filter((r) => typeof r.ts === 'number');
}

export function loadEvents(file) {
  const events = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line);
    events[rec.ev] = rec.ts;
  }
  return events;
}

function loadRun(dir) {
  const eventsFile = path.join(dir, 'events.jsonl');
  const reqFile = ['requests.log', 'requests.jsonl']
    .map((f) => path.join(dir, f))
    .find(fs.existsSync);
  if (!fs.existsSync(eventsFile) || !reqFile) return null;
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  return {
    name: path.basename(dir),
    meta,
    events: loadEvents(eventsFile),
    reqs: loadRequests(reqFile),
    complete: fs.existsSync(path.join(dir, '.complete')),
  };
}

// ── Tính chỉ số ──

const isOk = (r) => r.td !== undefined && r.status >= 200 && r.status < 300;

// Người gọi thấy gì: ok | structured (lỗi có `code`) | raw (lỗi mạng hoặc HTTP không có `code`) | hang (chưa có kết quả tại `until`).
export function classify(r, until) {
  if (r.td === undefined || r.td >= until) return 'hang';
  if (isOk(r)) return 'ok';
  if (r.status >= 400 && typeof r.code === 'string') return 'structured';
  return 'raw';
}

export function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(
    sorted.length - 1,
    Math.ceil((p / 100) * sorted.length) - 1,
  );
  return sorted[Math.max(idx, 0)];
}

export function median(values) {
  const xs = values
    .filter((v) => v !== null && v !== undefined && !Number.isNaN(v))
    .sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

export function analyzeRun(run, graceMs = 10_000) {
  const { fault_start: fs0, recover: rc, healthy } = run.events;
  if (fs0 === undefined || rc === undefined || healthy === undefined)
    return { ...base(run), invalid: 'thiếu mốc fault_start/recover/healthy' };
  const windowEnd = rc - graceMs;
  const windowReqs = run.reqs.filter((r) => r.ts >= fs0 && r.ts < windowEnd);
  const n = windowReqs.length;
  if (n === 0)
    return { ...base(run), invalid: 'không có request nào trong cửa sổ lỗi' };

  const counts = { ok: 0, structured: 0, raw: 0, hang: 0 };
  for (const r of windowReqs) counts[classify(r, rc)]++;
  const resolved = windowReqs.filter((r) => r.td !== undefined && r.td < rc);
  const lat = windowReqs
    .filter((r) => r.td !== undefined)
    .map((r) => r.td - r.ts)
    .sort((a, b) => a - b);

  const pre = run.reqs.filter((r) => r.ts < fs0);
  const post = run.reqs.filter((r) => r.ts >= healthy);
  const afterRecover = run.reqs.filter((r) => r.ts >= rc && isOk(r));
  const firstOk = afterRecover.length
    ? Math.min(...afterRecover.map((r) => r.td)) - rc
    : null;
  const expected = (run.meta.rate * (windowEnd - fs0)) / 1000;
  const pct = (x, total) => (total ? (100 * x) / total : null);

  const result = {
    ...base(run),
    n,
    resolvedPct: pct(resolved.length, n),
    okPct: pct(counts.ok, n),
    structuredPct: pct(counts.structured, n),
    rawPct: pct(counts.raw, n),
    hangPct: pct(counts.hang, n),
    hanging: counts.hang,
    p50: percentile(lat, 50),
    p95: percentile(lat, 95),
    firstOkMs: firstOk,
    preOkPct: pct(pre.filter(isOk).length, pre.length),
    postOkPct: pct(post.filter(isOk).length, post.length),
    rateRatio: n / expected,
  };
  const warns = [];
  if (result.preOkPct === null || result.preOkPct < 95)
    warns.push(`trước lỗi chỉ ${fmt(result.preOkPct)}% request thành công`);
  if (result.rateRatio < 0.9 || result.rateRatio > 1.1)
    warns.push(
      `gửi ${n} request, kỳ vọng ~${Math.round(expected)} (thiếu VU hoặc tải bị nghẽn?)`,
    );
  if (!run.complete) warns.push('lượt chưa có .complete (bị ngắt giữa chừng?)');
  return { ...result, warns };
}

function base(run) {
  return {
    name: run.name,
    fault: run.meta.fault,
    path: run.meta.path,
    mode: run.meta.mode,
    run: run.meta.run,
    warns: [],
  };
}

// ── Định dạng ──

// Báo cáo tiếng Việt dùng dấu phẩy thập phân.
function fmt(v, digits = 1) {
  return v === null || v === undefined
    ? '–'
    : v.toFixed(digits).replace(/\.0+$/, '').replace('.', ',');
}
function fmtMs(ms) {
  if (ms === null || ms === undefined) return '–';
  return ms >= 1000 ? `${fmt(ms / 1000)} s` : `${Math.round(ms)} ms`;
}

const COLUMNS = [
  {
    path: 'http',
    mode: 'before',
    head: 'HTTP – trước (gọi thẳng competition)',
  },
  { path: 'http', mode: 'after', head: 'HTTP – sau (qua gateway)' },
  { path: 's1', mode: 'before', head: 'S1 – trước (TCP thẳng, không timeout)' },
  {
    path: 's1',
    mode: 'after',
    head: 'S1 – sau (qua scoring: timeout 3 s + circuit breaker)',
  },
];
const ROWS = [
  ['Request tính trong cửa sổ lỗi', 'n', (v) => fmt(v, 0)],
  ['Thành công (2xx)', 'okPct', (v) => `${fmt(v)}%`],
  [
    'Lỗi có thân JSON rõ ràng (có `code`)',
    'structuredPct',
    (v) => `${fmt(v)}%`,
  ],
  ['Lỗi thô (lỗi mạng, HTTP không có `code`)', 'rawPct', (v) => `${fmt(v)}%`],
  ['Còn treo lúc khôi phục', 'hangPct', (v) => `${fmt(v)}%`],
  ['Đã có kết quả trước lúc khôi phục', 'resolvedPct', (v) => `${fmt(v)}%`],
  ['Thời gian chờ kết quả, p50', 'p50', fmtMs],
  ['Thời gian chờ kết quả, p95', 'p95', fmtMs],
  ['Số request còn treo lúc khôi phục', 'hanging', (v) => fmt(v, 0)],
  ['Từ khôi phục tới request mới đầu tiên thành công', 'firstOkMs', fmtMs],
  ['Thành công sau khi khỏe lại', 'postOkPct', (v) => `${fmt(v)}%`],
];

function renderTable(fault, results, graceS) {
  const cells = COLUMNS.map((c) =>
    results.filter(
      (r) =>
        !r.invalid &&
        r.fault === fault &&
        r.path === c.path &&
        r.mode === c.mode,
    ),
  );
  const lines = [
    `| Chỉ số | ${COLUMNS.map((c) => c.head).join(' | ')} |`,
    `|---|${COLUMNS.map(() => '---:').join('|')}|`,
  ];
  lines.push(`| Số lượt chạy | ${cells.map((c) => c.length).join(' | ')} |`);
  for (const [label, key, f] of ROWS) {
    lines.push(
      `| ${label} | ${cells.map((c) => (c.length ? f(median(c.map((r) => r[key]))) : '–')).join(' | ')} |`,
    );
  }
  return lines.join('\n');
}

// ── Hình dòng thời gian ──

const COLORS = {
  ok: '#2a9d8f',
  structured: '#e09f3e',
  raw: '#d1495b',
  hang: '#6c757d',
};
const LEGEND = [
  ['ok', 'thành công'],
  ['structured', 'lỗi có code'],
  ['raw', 'lỗi thô'],
  ['hang', 'treo tới lúc khôi phục, hoặc chưa bao giờ xong'],
];

export function renderFigure(fault, panels, title, graceMs = 10_000) {
  const W = 520,
    H = 280,
    M = { l: 52, r: 14, t: 34, b: 40 };
  const all = panels.flatMap((p) =>
    p.run ? p.run.reqs.map((r) => ({ r, fs0: p.run.events.fault_start })) : [],
  );
  if (!all.length) return null;
  const xmin =
    Math.floor(Math.min(...all.map(({ r, fs0 }) => (r.ts - fs0) / 1000)) / 10) *
    10;
  const xmax =
    Math.ceil(Math.max(...all.map(({ r, fs0 }) => (r.ts - fs0) / 1000)) / 10) *
    10;
  const lats = all
    .filter(({ r }) => r.td !== undefined)
    .map(({ r }) => (r.td - r.ts) / 1000);
  const ymax = Math.min(
    130,
    Math.max(5, Math.ceil(Math.max(...lats) / 5) * 5 + 5),
  );
  const out = [];
  const totalW = W * 2,
    totalH = H * 2 + 56;
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" font-family="sans-serif" font-size="11">`,
  );
  out.push(`<rect width="${totalW}" height="${totalH}" fill="#fff"/>`);
  out.push(
    `<text x="${totalW / 2}" y="18" text-anchor="middle" font-size="14" font-weight="bold" fill="#222">${esc(title)}</text>`,
  );
  panels.forEach((p, i) => {
    const ox = (i % 2) * W,
      oy = 24 + Math.floor(i / 2) * H;
    const sx = (x) => ox + M.l + ((x - xmin) / (xmax - xmin)) * (W - M.l - M.r);
    const sy = (y) =>
      oy + H - M.b - (Math.min(y, ymax) / ymax) * (H - M.t - M.b);
    out.push(
      `<text x="${ox + M.l}" y="${oy + 16}" font-weight="bold" fill="#222">${esc(p.title)}</text>`,
    );
    out.push(
      `<rect x="${sx(xmin)}" y="${sy(ymax)}" width="${sx(xmax) - sx(xmin)}" height="${sy(0) - sy(ymax)}" fill="none" stroke="#bbb"/>`,
    );
    for (let x = xmin; x <= xmax; x += 10) {
      out.push(
        `<line x1="${sx(x)}" x2="${sx(x)}" y1="${sy(0)}" y2="${sy(0) + 4}" stroke="#888"/><text x="${sx(x)}" y="${sy(0) + 16}" text-anchor="middle" fill="#444">${x}</text>`,
      );
    }
    for (let y = 0; y <= ymax; y += 5) {
      out.push(
        `<line x1="${sx(xmin) - 4}" x2="${sx(xmin)}" y1="${sy(y)}" y2="${sy(y)}" stroke="#888"/><text x="${sx(xmin) - 7}" y="${sy(y) + 4}" text-anchor="end" fill="#444">${y}</text>`,
      );
    }
    out.push(
      `<text x="${(sx(xmin) + sx(xmax)) / 2}" y="${oy + H - 6}" text-anchor="middle" fill="#444">thời điểm gửi request (giây, 0 = bắt đầu lỗi)</text>`,
    );
    out.push(
      `<text transform="translate(${ox + 12} ${(sy(0) + sy(ymax)) / 2}) rotate(-90)" text-anchor="middle" fill="#444">chờ tới kết quả (giây)</text>`,
    );
    if (!p.run) {
      out.push(
        `<text x="${(sx(xmin) + sx(xmax)) / 2}" y="${(sy(0) + sy(ymax)) / 2}" text-anchor="middle" fill="#999">chưa có dữ liệu</text>`,
      );
      return;
    }
    const { fault_start: fs0, recover: rc } = p.run.events;
    const rx = (rc - fs0) / 1000;
    for (const [x, label] of [
      [0, 'gây lỗi'],
      [rx, 'khôi phục'],
    ]) {
      out.push(
        `<line x1="${sx(x)}" x2="${sx(x)}" y1="${sy(0)}" y2="${sy(ymax)}" stroke="#333" stroke-dasharray="4 3"/><text x="${sx(x) + 3}" y="${sy(ymax) + 11}" fill="#333">${label}</text>`,
      );
    }
    for (const r of p.run.reqs) {
      const x = (r.ts - fs0) / 1000;
      // Trong cửa sổ tính của bảng: màu theo cùng định nghĩa (treo = chưa có kết quả lúc khôi phục). Ngoài cửa sổ (kể cả
      // vùng đệm cuối): màu theo kết quả cuối cùng, để khớp với bảng.
      const inWindow = r.ts >= fs0 && r.ts < rc - graceMs;
      const final = isOk(r)
        ? 'ok'
        : r.td === undefined
          ? 'hang'
          : r.status >= 400 && typeof r.code === 'string'
            ? 'structured'
            : 'raw';
      const cls = inWindow ? classify(r, rc) : final;
      const never = r.td === undefined;
      const y = never ? ymax : (r.td - r.ts) / 1000;
      out.push(
        never
          ? `<path d="M${sx(x) - 3} ${sy(y) + 3} L${sx(x) + 3} ${sy(y) + 3} L${sx(x)} ${sy(y) - 3} Z" fill="${COLORS.hang}"/>`
          : `<circle cx="${sx(x).toFixed(1)}" cy="${sy(y).toFixed(1)}" r="2.4" fill="${COLORS[cls]}" fill-opacity="0.8"/>`,
      );
    }
  });
  let lx = 20;
  for (const [cls, label] of LEGEND) {
    out.push(
      `<circle cx="${lx}" cy="${totalH - 14}" r="4" fill="${COLORS[cls]}"/><text x="${lx + 8}" y="${totalH - 10}" fill="#333">${esc(label)}</text>`,
    );
    lx += 44 + label.length * 6.2;
  }
  out.push('</svg>');
  return out.join('\n');
}
const esc = (s) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  );

// ── Chạy ──

function main() {
  const argv = process.argv.slice(2);
  const opt = (flag, dflt) =>
    argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : dflt;
  const positional = argv.filter(
    (a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--')),
  );
  const root = path.resolve(positional[0] ?? path.join(HERE, 'results'));
  const mdFile = path.resolve(opt('--md', path.join(root, 'summary.md')));
  const imgDir = path.resolve(
    opt('--img', path.join(HERE, '..', '..', 'Docs', 'images')),
  );
  const dirs = fs
    .readdirSync(root, { withFileTypes: true })
    .filter(
      (d) =>
        d.isDirectory() &&
        /^(stop|pause)-(http|s1)-(before|after)-r\d+$/.test(d.name),
    );
  const runs = dirs
    .map((d) => loadRun(path.join(root, d.name)))
    .filter(Boolean);
  if (!runs.length) {
    console.error(`Không có lượt nào trong ${root}`);
    process.exit(1);
  }
  const graceS = Number(opt('--grace', 10));
  const results = runs.map((r) => analyzeRun(r, graceS * 1000));

  const md = [
    '# Kết quả đo lỗi (trung vị các lượt chạy)',
    '',
    `Cửa sổ tính: request gửi từ lúc bắt đầu lỗi tới ${graceS} giây trước lúc khôi phục (bỏ ${graceS} giây cuối vì request gửi sát lúc khôi phục chưa kịp hết timeout).`,
    '',
  ];
  for (const fault of ['stop', 'pause']) {
    md.push(
      `## ${fault === 'stop' ? 'Competition bị stop (sập hẳn)' : 'Competition bị pause (treo)'}`,
      '',
      renderTable(fault, results, graceS),
      '',
    );
  }
  const warnings = results.flatMap((r) =>
    r.invalid
      ? [`${r.name}: BỎ QUA, ${r.invalid}`]
      : r.warns.map((w) => `${r.name}: ${w}`),
  );
  if (warnings.length)
    md.push('## Cảnh báo', '', ...warnings.map((w) => `- ${w}`), '');
  fs.mkdirSync(path.dirname(mdFile), { recursive: true });
  fs.writeFileSync(mdFile, md.join('\n'));
  console.log(`Đã ghi ${mdFile}`);
  warnings.forEach((w) => console.warn(`CẢNH BÁO ${w}`));

  fs.mkdirSync(imgDir, { recursive: true });
  for (const fault of ['stop', 'pause']) {
    // Hình lấy lượt có số thứ tự nhỏ nhất của từng ô (không chọn lượt "đẹp").
    const panels = [
      ['before', 'http'],
      ['before', 's1'],
      ['after', 'http'],
      ['after', 's1'],
    ].map(([mode, p]) => {
      const run = runs
        .filter(
          (r) =>
            r.meta.fault === fault &&
            r.meta.path === p &&
            r.meta.mode === mode &&
            analyzeRun(r, graceS * 1000).invalid === undefined,
        )
        .sort((a, b) => a.meta.run - b.meta.run)[0];
      const where = p === 'http' ? 'HTTP' : 'S1';
      return {
        title: `${where} – ${mode === 'before' ? 'trước (gọi thẳng)' : 'sau (qua lớp xử lý)'}`,
        run,
      };
    });
    const svg = renderFigure(
      fault,
      panels,
      `Competition bị ${fault === 'stop' ? 'stop' : 'pause'}: thời gian chờ của từng request`,
      graceS * 1000,
    );
    if (!svg) continue;
    const file = path.join(imgDir, `fault-k6-${fault}.svg`);
    fs.writeFileSync(file, svg);
    console.log(`Đã ghi ${file}`);
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
