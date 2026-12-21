// Đo phản ứng của luồng mở trận (sân → gateway → scoring → competition qua S1) khi competition bình thường, bị tắt
// hoặc bị treo. In bảng: số request theo mã trả về, độ trễ p50/p95/max, tổng thời gian; rồi kiểm service khác còn sống.
// Cách chạy và kết quả đo: Docs/thu-nghiem-loi.md. Ví dụ:
//   node scripts/fault-test.mjs "competition tắt"            (40 request, 4 song song)
//   N=60 CONCURRENCY=8 node scripts/fault-test.mjs "..."
const GATEWAY_URL = process.env.GATEWAY_URL ?? 'http://localhost:3100';
const VENUE_API_KEY =
  process.env.VENUE_API_KEY ?? 'local-venue-key-0123456789abcdef0123456789';
const N = Number(process.env.N ?? 40);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 4);
const label = process.argv[2] ?? 'không tên';

const body = JSON.stringify({
  openId: 'fault-test',
  match: {
    eventId: 1,
    bout: 1,
    category: 'Nam 62kg',
    round: 'Tứ kết',
    red: { name: 'A', club: 'CLB A' },
    blue: { name: 'B', club: 'CLB B' },
  },
});

// Gửi một lệnh mở trận, trả mã HTTP + mã lỗi + thời gian (ms). Quá 15 giây thì coi là treo.
async function openOnce(i) {
  const start = performance.now();
  try {
    const res = await fetch(
      `${GATEWAY_URL}/api/scoring/venue/matches/${i + 1}/open`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-venue-key': VENUE_API_KEY,
        },
        body,
        signal: AbortSignal.timeout(15_000),
      },
    );
    const json = await res.json().catch(() => ({}));
    return {
      status: res.status,
      code: json.code ?? json.message ?? '',
      ms: performance.now() - start,
    };
  } catch (error) {
    return { status: 'treo', code: error.name, ms: performance.now() - start };
  }
}

const pct = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

const results = [];
const t0 = performance.now();
for (let i = 0; i < N; i += CONCURRENCY) {
  const batch = Array.from({ length: Math.min(CONCURRENCY, N - i) }, (_, k) =>
    openOnce(i + k),
  );
  results.push(...(await Promise.all(batch)));
}
const total = performance.now() - t0;

const byCode = {};
for (const r of results)
  byCode[`${r.status} ${r.code}`] = (byCode[`${r.status} ${r.code}`] ?? 0) + 1;
const ms = results.map((r) => r.ms).sort((a, b) => a - b);

// Service khác vẫn phải trả lời trong lúc competition lỗi (lỗi không lan).
const probe = async (path) =>
  (
    await fetch(`${GATEWAY_URL}${path}`, {
      signal: AbortSignal.timeout(5000),
    }).catch(() => ({ status: 'lỗi' }))
  ).status;
const others = {
  identity: await probe('/api/identity/health'),
  commerce: await probe('/api/commerce/health'),
  scoring: await probe('/api/scoring/health'),
};

console.log(`\n## ${label}  (N=${N}, song song ${CONCURRENCY})`);
console.table(byCode);
console.log(
  `p50 ${ms[Math.floor(ms.length / 2)].toFixed(0)} ms | p95 ${pct(ms, 95).toFixed(0)} ms | max ${ms.at(-1).toFixed(0)} ms | tổng ${(total / 1000).toFixed(1)} s`,
);
console.log(`service khác: ${JSON.stringify(others)}`);
// Dòng markdown để chép vào Docs/thu-nghiem-loi.md
console.log(
  `| ${label} | ${Object.entries(byCode)
    .map(([k, v]) => `${k}: ${v}`)
    .join(
      '<br>',
    )} | ${ms[Math.floor(ms.length / 2)].toFixed(0)} | ${pct(ms, 95).toFixed(0)} | ${ms.at(-1).toFixed(0)} | ${(total / 1000).toFixed(1)} |`,
);
