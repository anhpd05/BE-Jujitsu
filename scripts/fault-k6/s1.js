// Tải S1, chế độ "sau": GET /api/scoring/venue/day-package qua scoring (client TCP có timeout 3 giây, toHttpError → 504/503).
// Chế độ "trước" (gọi thẳng TCP 4002 của competition, không timeout) là s1-probe.mjs.
// Chọn day-package vì chỉ ĐỌC: thử trên VPS dùng chung không đổi trạng thái trận nào.
//   Cần: SCORING_URL (vd http://scoring:3005), EVENT_ID, DAY, và khóa venue ở file /secrets/venue-key (mount :ro).
// Khóa đọc từ file, không qua biến môi trường hay tham số dòng lệnh (lộ trong `docker inspect`, `ps`), và không bao giờ in ra.
import http from 'k6/http';
import { logDone, logSent } from './lib/log.js';

const SCORING_URL = __ENV.SCORING_URL;
if (!SCORING_URL) throw new Error('Thiếu SCORING_URL');
if (!__ENV.EVENT_ID || !__ENV.DAY) throw new Error('Thiếu EVENT_ID hoặc DAY');
const VENUE_KEY = open('/secrets/venue-key').trim();
if (!VENUE_KEY) throw new Error('File /secrets/venue-key rỗng');

const MODE = 'after';
const RATE = Number(__ENV.RATE || 5);
const DURATION = __ENV.DURATION || '900s';
const PRE_VUS = Number(__ENV.PRE_VUS || RATE * 40);
const MAX_VUS = Number(__ENV.MAX_VUS || PRE_VUS * 2);
const URL = `${SCORING_URL}/api/scoring/venue/day-package?eventId=${__ENV.EVENT_ID}&day=${__ENV.DAY}`;
const PARAMS = { timeout: '30s', headers: { 'x-venue-key': VENUE_KEY } };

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
  logSent(id, 's1', MODE, ts);
  const res = http.get(URL, PARAMS);
  logDone(id, 's1', MODE, ts, res);
}
