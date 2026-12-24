// Mở bán vé demo như BTC thao tác trên CMS, chỉ qua API admin: 3 buổi, buổi đầu vào thứ Bảy kế tiếp.
//   API_URL=http://localhost:3100/api node scripts/commerce-demo-tickets.mjs
// Chạy lại không tạo trùng: buổi cùng tên giải, cùng tên buổi, còn ở tương lai thì bỏ qua.
// Tài khoản admin lấy từ biến môi trường SEED_SUPER_ADMIN_* hoặc apps/identity/.env, không in ra.
import { existsSync, readFileSync } from 'node:fs';

const API_URL = process.env.API_URL ?? 'http://localhost:3100/api';
const ENV_FILE = process.env.ENV_FILE ?? 'apps/identity/.env';
const EVENT_NAME = 'Giải vô địch Jujitsu Quốc gia 2026';
const DAY_MS = 24 * 60 * 60_000;
// Giờ Việt Nam không đổi theo mùa nên cộng thẳng 7 giờ.
const VN_OFFSET_MS = 7 * 60 * 60_000;

const SESSIONS = [
  {
    name: 'Chung kết Newaza NoGi',
    short_name: 'Chung kết NoGi',
    doors: '18:45',
    start: '19:30',
  },
  {
    name: 'Contact · vòng loại đến chung kết',
    short_name: 'Contact',
    doors: '07:30',
    start: '08:00',
  },
  {
    name: 'Duo Classic · Lễ bế mạc',
    short_name: 'Duo · Bế mạc',
    doors: '17:45',
    start: '18:30',
  },
];

// Giá theo biến PRICE_VND (vd. 2000 để thử tiền thật số nhỏ); không đặt thì dùng giá thường.
const testPrice = process.env.PRICE_VND ? Number(process.env.PRICE_VND) : null;
const ZONES = [
  {
    code: 'VIP',
    name: 'VIP sát thảm',
    note: 'Hai hàng ghế sát khu thi đấu · kèm rashguard giải',
    price: testPrice ?? 450_000,
    seat_rows: 2,
  },
  {
    code: 'A',
    name: 'Khán đài A',
    note: 'Chính diện thảm 1, cùng hướng camera phát sóng',
    price: testPrice ?? 250_000,
    seat_rows: 4,
  },
  {
    code: 'B',
    name: 'Khán đài B',
    note: 'Ghế tự do · vào cửa theo thứ tự',
    price: testPrice ?? 150_000,
    capacity: 120,
  },
  {
    code: 'C',
    name: 'Khán đài C',
    note: 'Ghế tự do · vào cửa theo thứ tự',
    price: testPrice ?? 150_000,
    capacity: 120,
  },
];

function readSecret(name) {
  if (process.env[name]) return process.env[name];
  const text = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8') : '';
  const value = text.match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]?.trim();
  if (!value) throw new Error(`Thiếu ${name}`);
  return value.replace(/^(['"])(.*)\1$/, '$2');
}

async function callApi(method, path, { token, body } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`${method} ${path}: ${res.status} ${data.code ?? ''}`);
  }
  return data;
}

// Ngày (yyyy-mm-dd, giờ Việt Nam) của thứ Bảy kế tiếp, luôn sau hôm nay, cộng thêm `offset` ngày.
function saturdayPlus(offset) {
  const today = new Date(Date.now() + VN_OFFSET_MS);
  const untilSaturday = (6 - today.getUTCDay() + 7) % 7 || 7;
  return new Date(today.getTime() + (untilSaturday + offset) * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

const { access_token: token } = await callApi(
  'POST',
  '/identity/admin/auth/login',
  {
    body: {
      email: readSecret('SEED_SUPER_ADMIN_EMAIL'),
      password: readSecret('SEED_SUPER_ADMIN_PASSWORD'),
    },
  },
);
const { items } = await callApi('GET', '/commerce/admin/ticket-sessions', {
  token,
});
for (const [index, { doors, start, ...session }] of SESSIONS.entries()) {
  const exists = items.some(
    (item) =>
      item.event_name === EVENT_NAME &&
      item.name === session.name &&
      new Date(item.starts_at) > new Date(),
  );
  if (exists) {
    console.log(`Đã có: ${session.name}`);
    continue;
  }
  const day = saturdayPlus(index);
  const created = await callApi('POST', '/commerce/admin/ticket-sessions', {
    token,
    body: {
      ...session,
      event_name: EVENT_NAME,
      venue: 'Cung thể thao Tiên Sơn · Đà Nẵng',
      gate: 'Cổng 3',
      doors_open_at: `${day}T${doors}:00+07:00`,
      starts_at: `${day}T${start}:00+07:00`,
      zones: ZONES,
    },
  });
  console.log(`Mở bán #${created.id}: ${session.name}, ${day} ${start}`);
}
