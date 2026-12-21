// Chạy cả ma trận cục bộ: 2 lỗi × 2 đường × 2 chế độ × RUNS lần, CONC lượt song song (mỗi lượt cổng riêng).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const [outRoot, runs = '3', conc = '8'] = process.argv.slice(2);
const jobs = [];
for (let r = 1; r <= Number(runs); r++)
  for (const f of ['stop', 'pause'])
    for (const k of ['http', 's1'])
      for (const m of ['before', 'after']) jobs.push([f, k, m, r]);
let next = 0,
  failed = 0;
const t0 = Date.now();
async function worker(w) {
  while (next < jobs.length) {
    const i = next++;
    const [f, k, m, r] = jobs[i];
    await new Promise((ok) =>
      spawn(
        'node',
        [
          fileURLToPath(new URL('./sim.mjs', import.meta.url)),
          f,
          k,
          m,
          String(r),
          String(21000 + i * 4),
          outRoot,
        ],
        { stdio: 'inherit' },
      ).on('exit', (c) => {
        if (c) failed++;
        console.log(
          `[${Math.round((Date.now() - t0) / 1000)}s] xong ${f}-${k}-${m}-r${r} (exit ${c})`,
        );
        ok();
      }),
    );
  }
}
await Promise.all(Array.from({ length: Number(conc) }, (_, w) => worker(w)));
console.log(
  `HẾT: ${jobs.length} lượt, lỗi ${failed}, ${Math.round((Date.now() - t0) / 1000)}s`,
);
