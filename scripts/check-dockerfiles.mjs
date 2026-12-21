// Kiểm 6 Dockerfile ở apps/<service>/ cùng khuôn: bỏ tên service đi thì phải giống hệt nhau. Lệch thì in tên file, exit 1.
// Chạy: node scripts/check-dockerfiles.mjs
import { readFileSync } from 'node:fs';

const apps = [
  'gateway',
  'identity',
  'competition',
  'commerce',
  'scoring',
  'scoring-venue',
];
const shape = (app) =>
  readFileSync(`apps/${app}/Dockerfile`, 'utf8')
    .replace(/\r\n/g, '\n')
    .replaceAll(app, '<APP>');
const base = shape(apps[0]);
const drifted = apps.filter((app) => shape(app) !== base);
if (drifted.length) {
  console.error(
    `Dockerfile lệch khuôn của apps/${apps[0]}/Dockerfile: ${drifted.join(', ')}`,
  );
  process.exit(1);
}
console.log(`OK: ${apps.length} Dockerfile cùng khuôn`);
