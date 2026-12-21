// Xuất tệp OpenAPI của 4 service ra openapi/<service>.json (nộp kèm báo cáo, nhập vào Postman được).
// Spec do chính service sinh từ controller/DTO (setupSwagger), script chỉ tải qua gateway rồi ghi file.
// Chạy khi hệ thống đang chạy:  docker compose up -d  →  node scripts/export-openapi.mjs
// Gateway khác địa chỉ mặc định: GATEWAY_URL=http://localhost:3000 node scripts/export-openapi.mjs
import { mkdir, writeFile } from 'node:fs/promises';

const GATEWAY_URL = process.env.GATEWAY_URL ?? 'http://localhost:3100';
const SERVICES = ['identity', 'competition', 'commerce', 'scoring'];

await mkdir('openapi', { recursive: true });
for (const service of SERVICES) {
  const res = await fetch(`${GATEWAY_URL}/api/${service}/docs-json`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`${service}: gateway trả ${res.status}`);
  const spec = await res.json();
  if (!spec.openapi || !spec.paths)
    throw new Error(`${service}: không phải OpenAPI`);
  await writeFile(
    `openapi/${service}.json`,
    `${JSON.stringify(spec, null, 2)}\n`,
  );
  console.log(
    `openapi/${service}.json: ${Object.keys(spec.paths).length} path`,
  );
}
