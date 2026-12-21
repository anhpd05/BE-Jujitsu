// Tải đọc công khai: GET /api/competition/public/events.
//   MODE=before → gọi THẲNG competition (DIRECT_URL, vd http://competition:3002), không qua lớp xử lý.
//   MODE=after  → gọi qua gateway (GATEWAY_URL, vd http://gateway:3000): proxy timeout 10 giây, 503/504 có requestId.
// Tải MỞ (constant-arrival-rate): request gửi đều dù request trước chưa xong. Tải đóng (VU chờ response rồi mới gửi tiếp)
// sẽ làm cột "trước" trông thành công hơn khi pause: VU treo thì ngừng gửi, nên ít request hỏng được ghi nhận.
import http from 'k6/http';
import { logDone, logSent } from './lib/log.js';

const MODE = __ENV.MODE;
if (MODE !== 'before' && MODE !== 'after') {
  throw new Error('MODE phải là before hoặc after');
}
const BASE = MODE === 'before' ? __ENV.DIRECT_URL : __ENV.GATEWAY_URL;
if (!BASE)
  throw new Error('Thiếu DIRECT_URL (before) hoặc GATEWAY_URL (after)');

const RATE = Number(__ENV.RATE || 5); // request mỗi giây
const DURATION = __ENV.DURATION || '900s'; // run.sh dừng k6 sớm hơn khi xong lượt đo
// Mỗi request treo giữ một VU: tối đa RATE × 30 giây = 150 request treo cùng lúc khi pause; cấp 200 VU, tối đa gấp đôi.
// (Mỗi VU vài MB: không cấp dư nhiều trên VPS dùng chung. Thiếu VU thì analyze.mjs cảnh báo số request gửi bị hụt.)
const PRE_VUS = Number(__ENV.PRE_VUS || RATE * 40);
const MAX_VUS = Number(__ENV.MAX_VUS || PRE_VUS * 2);
// "Trước": 120 giây để request treo còn treo khi tới lúc khôi phục, k6 không tự cắt giùm. "Sau": gateway tự cắt ở 10 giây.
const TIMEOUT = MODE === 'before' ? '120s' : '30s';
const URL = `${BASE}/api/competition/public/events`;

export const options = {
  scenarios: {
    load: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: PRE_VUS,
      maxVUs: MAX_VUS,
      gracefulStop: '5s',
    },
  },
};

export default function () {
  const id = `${__VU}-${__ITER}`;
  const ts = Date.now();
  logSent(id, 'http', MODE, ts);
  const res = http.get(URL, { timeout: TIMEOUT });
  logDone(id, 'http', MODE, ts, res);
}
