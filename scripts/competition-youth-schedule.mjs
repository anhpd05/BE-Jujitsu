// Sơ đồ và lịch 2 ngày cho "Giải vô địch trẻ Jujitsu toàn quốc 2026" như BTC thao tác, chỉ qua API admin: 8 nội dung
// khóa danh sách, bốc thăm loại trực tiếp (tách VĐV cùng đoàn) rồi công bố; ngày 1 đánh tứ kết, ngày 2 bán kết rồi
// chung kết, 2 sàn mỗi ngày. Để lại 2 nội dung (Nam 73kg, Nữ 63kg) chưa khóa, chưa bốc để BTC tự làm sơ đồ trên CMS.
// Không ghi kết quả: trận chấm trên venue. Chạy sau scripts/competition-youth-event.mjs.
//   cd BE-Jujitsu && node scripts/competition-youth-schedule.mjs   (API_URL mặc định là API deployed)
// Chạy lại không tạo trùng: nội dung đã có sơ đồ thì không bốc lại, lịch đã công bố thì không xếp lại.
import { readFileSync } from 'node:fs';

const API_URL = process.env.API_URL ?? 'https://api.anhpddev.com/api';
const ENV_FILE = 'apps/identity/.env';
const EVENT_NAME = 'Giải vô địch trẻ Jujitsu toàn quốc 2026';
const KEEP_FOR_CMS = ['FY-NAM73', 'FY-NU63'];
// 2 hiệp × 3 phút cùng thời gian nghỉ, gọi tên: 10 phút một trận.
const MATCH_MINUTES = 10;
const SLOT_PLAN = [
  { day: 1, name: 'Sàn 1', start_time: '08:00' },
  { day: 1, name: 'Sàn 2', start_time: '08:00' },
  { day: 2, name: 'Sàn 1', start_time: '08:00' },
  { day: 2, name: 'Sàn 2', start_time: '08:00' },
];

function readEnvValue(key) {
  const line = readFileSync(ENV_FILE, 'utf8')
    .split(/\r?\n/)
    .find((row) => row.startsWith(`${key}=`));
  if (!line) throw new Error(`Thiếu ${key} trong ${ENV_FILE}`);
  return line.slice(key.length + 1).replace(/^(["'])(.*)\1$/, '$2');
}

let token = '';
// Gọi API qua gateway; 503 thoáng qua thì thử lại vài lần, lỗi khác ném kèm body của BE.
async function api(method, path, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 503 && attempt < 4) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      continue;
    }
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  }
}
const items = (response) =>
  Array.isArray(response) ? response : response.items;

// Ngày YYYY-MM-DD (giờ VN) của lúc bắt đầu giải cộng `offset` ngày.
function eventDate(startTime, offset) {
  const date = new Date(new Date(startTime).getTime() + offset * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}

// Ngày 1: các vòng trước bán kết (sơ đồ 8 là tứ kết); ngày 2: bán kết rồi chung kết.
const matchDay = (match) =>
  match.bracket_rounds - match.round_number <= 1 ? 2 : 1;

// Mỗi ngày chia nội dung vào sàn đang ít trận nhất; trong sàn xếp theo vòng trước (đánh hết bán kết rồi mới chung kết,
// VĐV vào chung kết có thời gian nghỉ), rồi theo nội dung, vị trí nhánh.
function buildBoard(event, matches, categoryIds) {
  const days = [1, 2].map((day) => ({
    day,
    date: eventDate(event.start_time, day - 1),
  }));
  const slots = SLOT_PLAN.map((plan, index) => ({
    ...plan,
    match_minutes: MATCH_MINUTES,
    rest_minutes: 0,
    delay_minutes: 0,
    max_matches: null,
    display_order: index,
    queue: [],
  }));
  for (const { day } of days) {
    const daySlots = slots.filter((slot) => slot.day === day);
    for (const categoryId of categoryIds) {
      const target = daySlots.reduce((least, slot) =>
        slot.queue.length < least.queue.length ? slot : least,
      );
      target.queue.push(
        ...matches.filter(
          (match) =>
            match.category_id === categoryId && matchDay(match) === day,
        ),
      );
    }
    for (const slot of daySlots)
      slot.queue = slot.queue
        .sort(
          (left, right) =>
            left.round_number - right.round_number ||
            left.category_id - right.category_id ||
            left.id - right.id,
        )
        .map((match) => match.id);
  }
  return { days, slots };
}

// Công bố lịch cả giải; gateway cắt request sau 10 giây (504) nhưng competition vẫn ghi xong: gặp 504 thì chờ tới khi
// lịch có lúc công bố.
async function publishSchedule(eventId, body) {
  try {
    const published = await api(
      'POST',
      `/competition/admin/events/${eventId}/schedule/publish`,
      body,
    );
    console.log(`+ Công bố lịch: ${published.written} trận`);
    return;
  } catch (error) {
    if (!error.message.includes('→ 504')) throw error;
  }
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const schedule = await api(
      'GET',
      `/competition/admin/events/${eventId}/schedule`,
    );
    if (schedule.published_at) {
      console.log('+ Công bố lịch xong (gateway đã cắt chờ ở 10 giây)');
      return;
    }
  }
  throw new Error('Công bố lịch quá 150 giây vẫn chưa xong');
}

async function main() {
  token = (
    await api('POST', '/identity/admin/auth/login', {
      email: readEnvValue('SEED_SUPER_ADMIN_EMAIL'),
      password: readEnvValue('SEED_SUPER_ADMIN_PASSWORD'),
    })
  ).access_token;

  const event = items(
    await api(
      'GET',
      `/competition/admin/events?limit=100&search=${encodeURIComponent(EVENT_NAME)}`,
    ),
  ).find((row) => row.name === EVENT_NAME);
  if (!event)
    throw new Error(
      `Chưa có giải "${EVENT_NAME}" (chạy competition-youth-event.mjs trước)`,
    );

  // Sơ đồ 8 nội dung: chưa khóa thì khóa, chưa bốc thì bốc, nháp thì công bố.
  const categories = items(
    await api('GET', `/competition/admin/events/${event.id}/categories`),
  )
    .filter((category) => !KEEP_FOR_CMS.includes(category.code))
    .sort((left, right) => left.id - right.id);
  for (const category of categories) {
    if (category.bracket === 'published') continue;
    if (!category.is_locked)
      await api('POST', `/competition/admin/categories/${category.id}/lock`);
    if (category.bracket === 'none')
      await api(
        'POST',
        `/competition/admin/categories/${category.id}/bracket`,
        {
          type: 'SINGLE_ELIMINATION',
          avoid_same_club: true,
        },
      );
    await api(
      'POST',
      `/competition/admin/categories/${category.id}/bracket/publish`,
    );
    console.log(`+ Sơ đồ ${category.name}`);
  }

  // Lịch: chưa công bố thì xếp, kiểm cảnh báo rồi công bố cả giải.
  const schedule = await api(
    'GET',
    `/competition/admin/events/${event.id}/schedule`,
  );
  if (schedule.published_at) {
    console.log('= Lịch đã công bố, không xếp lại');
  } else {
    const categoryIds = categories.map((category) => category.id);
    const matches = items(
      await api(
        'GET',
        `/competition/admin/events/${event.id}/matches?published=1`,
      ),
    ).filter((match) => categoryIds.includes(match.category_id));
    const board = buildBoard(event, matches, categoryIds);
    const saved = await api(
      'PUT',
      `/competition/admin/events/${event.id}/schedule`,
      board,
    );
    if (saved.warnings.length > 0)
      throw new Error(
        `Lịch nháp có cảnh báo, không công bố:\n${saved.warnings.join('\n')}`,
      );
    await publishSchedule(event.id, {
      board: { days: board.days, slots: saved.slots },
      scope: 'all',
      day: 1,
    });
  }

  // Tổng kết theo sàn.
  const matches = items(
    await api(
      'GET',
      `/competition/admin/events/${event.id}/matches?published=1`,
    ),
  );
  const finalSchedule = await api(
    'GET',
    `/competition/admin/events/${event.id}/schedule`,
  );
  console.table(
    finalSchedule.slots.map((slot) => {
      const slotMatches = matches
        .filter((match) => match.slot_id === slot.id)
        .sort((left, right) => left.queue_position - right.queue_position);
      return {
        Ngày: slot.day,
        Sàn: slot.name,
        Trận: slotMatches.length,
        'Bắt đầu': slotMatches[0]?.time ?? '',
        'Trận cuối': slotMatches.at(-1)?.time ?? '',
        Vòng: [...new Set(slotMatches.map((match) => match.round_label))].join(
          ', ',
        ),
      };
    }),
  );
  console.log(JSON.stringify({ eventId: event.id, keptForCms: KEEP_FOR_CMS }));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
