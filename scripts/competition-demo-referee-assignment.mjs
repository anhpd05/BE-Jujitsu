// Tạo một giải thử để kiểm màn Phân công trọng tài: mọi trận đều CHƯA ĐẤU, lịch đã công bố, trọng tài có sẵn.
// Chỉ gọi API admin qua gateway, như BTC thao tác trên CMS.
//   npx nx run-many -t serve -p identity gateway competition   (cửa sổ khác; DB là DB chung trên VPS)
//   node scripts/competition-demo-referee-assignment.mjs        (chạy từ thư mục BE-Jujitsu)
// Mỗi lần chạy tạo một giải mới "Thử phân công TT <số giây>", không đụng giải khác. Dữ liệu để lại cho cả nhóm xem.
// Nội dung: 4 hạng mục loại trực tiếp (hai loại hình × nam/nữ, 8 VĐV mỗi hạng, VĐV không trùng giữa các hạng) xếp vào
// 2 sàn một ngày; 12 trọng tài (có người trung lập, có người chưa có đơn vị, vài người cùng đơn vị với VĐV) cho cả hai sàn.
// Sau đó vào CMS → Phân công: chọn giải này, ngày 1; chọn trọng tài đài rồi bấm "Bốc thăm" ở từng trận.
import { readFileSync } from 'node:fs';

const API_URL = process.env.API_URL ?? 'http://localhost:3100/api';
const ENV_FILE = process.env.ENV_FILE ?? 'apps/identity/.env';
const ATHLETES_PER_CATEGORY = 8;
const MIN_ATHLETES_PER_CATEGORY = 4;
const REFEREE_COUNT = 12;
const MATCH_MINUTES = 10;
const SLOT_START_TIME = '08:00';
const MIN_ADULT_AGE = 18;

function readEnvValue(key) {
  const line = readFileSync(ENV_FILE, 'utf8')
    .split(/\r?\n/)
    .find((row) => row.startsWith(`${key}=`));
  if (!line) throw new Error(`Thiếu ${key} trong ${ENV_FILE}`);
  return line.slice(key.length + 1).replace(/^(["'])(.*)\1$/, '$2');
}

let accessToken = '';

// Gọi API qua gateway; lỗi HTTP ném kèm method, đường dẫn, mã và body lỗi của BE.
async function api(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok)
    throw new Error(`${method} ${path} → ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

// Ngày YYYY-MM-DD (giờ VN) của một thời điểm.
const vnDate = (date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    date,
  );

// Toàn bộ VĐV đang hoạt động (phân trang).
async function listActiveAthletes() {
  const athletes = [];
  for (let page = 1; ; page++) {
    const result = await api(
      'GET',
      `/competition/admin/athletes?limit=100&page=${page}`,
    );
    athletes.push(...result.items);
    if (result.items.length === 0 || athletes.length >= result.total) break;
  }
  return athletes.filter((athlete) => athlete.is_active && athlete.dob);
}

// Lấy tối đa `count` VĐV chưa dùng, đúng giới tính, đủ tuổi người lớn tại năm thi đấu; xen kẽ đơn vị để mỗi hạng có nhiều đoàn.
function pickAthletes(pool, gender, eventYear, used, count) {
  const eligible = pool.filter(
    (athlete) =>
      !used.has(athlete.id) &&
      athlete.gender === gender &&
      eventYear - Number(athlete.dob.slice(0, 4)) >= MIN_ADULT_AGE,
  );
  const byClub = new Map();
  for (const athlete of eligible) {
    byClub.set(athlete.club_id, [
      ...(byClub.get(athlete.club_id) ?? []),
      athlete,
    ]);
  }
  const queues = [...byClub.values()];
  const picked = [];
  while (picked.length < count && queues.some((queue) => queue.length > 0)) {
    for (const queue of queues) {
      if (picked.length >= count) break;
      const next = queue.shift();
      if (next) picked.push(next);
    }
  }
  return picked;
}

async function main() {
  const login = await api('POST', '/identity/admin/auth/login', {
    email: readEnvValue('SEED_SUPER_ADMIN_EMAIL'),
    password: readEnvValue('SEED_SUPER_ADMIN_PASSWORD'),
  });
  accessToken = login.access_token;

  // Bước 1: giải mới, bắt đầu sau 14 ngày.
  const start = new Date(Date.now() + 14 * 86400000);
  const eventDay = vnDate(start);
  const eventYear = Number(eventDay.slice(0, 4));
  const stamp = String(Math.floor(Date.now() / 1000));
  const event = await api('POST', '/competition/admin/events', {
    name: `Thử phân công TT ${stamp}`,
    start_time: `${eventDay}T08:00:00+07:00`,
    location_name: 'Nhà thi đấu thử',
  });
  console.log(`+ Giải ${event.id}: ${event.name}`);

  // Bước 2: hạng mục. Chỉ tạo hạng nào còn đủ VĐV; mỗi VĐV chỉ vào một hạng để lịch không chồng giờ.
  const disciplines = (await api('GET', '/competition/admin/disciplines'))
    .filter((discipline) => discipline.is_active !== false)
    .slice(0, 2);
  if (disciplines.length === 0) throw new Error('Chưa có loại hình thi đấu');
  const pool = await listActiveAthletes();
  const used = new Set();
  const plan = [];
  for (const discipline of disciplines) {
    for (const gender of ['M', 'F']) {
      const athletes = pickAthletes(
        pool,
        gender,
        eventYear,
        used,
        ATHLETES_PER_CATEGORY,
      );
      if (athletes.length < MIN_ATHLETES_PER_CATEGORY) continue;
      athletes.forEach((athlete) => used.add(athlete.id));
      plan.push({ discipline, gender, athletes });
    }
  }
  if (plan.length === 0)
    throw new Error('Không đủ VĐV người lớn để lập hạng mục nào');

  const categories = [];
  for (const { discipline, gender, athletes } of plan) {
    const name = `${discipline.name_vi ?? discipline.name ?? discipline.code} ${gender === 'M' ? 'Nam' : 'Nữ'} O${MIN_ADULT_AGE} (thử TT ${stamp})`;
    const created = await api(
      'POST',
      `/competition/admin/events/${event.id}/categories/bulk`,
      {
        discipline_id: discipline.id,
        gender,
        age_min: MIN_ADULT_AGE,
        age_max: null,
        type: 'INDIVIDUAL',
        bracket_type: 'SINGLE_ELIMINATION',
        rows: [{ name }],
      },
    );
    if (created.failed?.length > 0)
      throw new Error(`Tạo hạng mục lỗi: ${JSON.stringify(created.failed)}`);
    // Response chỉ trả số hạng mục đã tạo, nên đọc lại danh sách để lấy id theo tên.
    const category = (
      await api('GET', `/competition/admin/events/${event.id}/categories`)
    ).find((row) => row.name === name);
    if (!category) throw new Error(`Không thấy hạng mục vừa tạo: ${name}`);
    categories.push({ id: category.id, name, athletes });
    console.log(`+ Hạng mục ${name}: ${athletes.length} VĐV`);
  }

  // Bước 3: đăng ký và duyệt từng VĐV.
  for (const category of categories) {
    for (const athlete of category.athletes) {
      const registration = await api(
        'POST',
        `/competition/admin/events/${event.id}/registrations/individual`,
        { category_id: category.id, athlete_id: athlete.id },
      );
      await api(
        'POST',
        `/competition/admin/registrations/${registration.id}/approve`,
      );
    }
  }

  // Bước 4: khóa danh sách, bốc thăm tách VĐV cùng đoàn, công bố sơ đồ.
  for (const category of categories) {
    await api('POST', `/competition/admin/categories/${category.id}/lock`);
    await api('POST', `/competition/admin/categories/${category.id}/bracket`, {
      type: 'SINGLE_ELIMINATION',
      avoid_same_club: true,
    });
    await api(
      'POST',
      `/competition/admin/categories/${category.id}/bracket/publish`,
    );
  }

  // Bước 5: lịch một ngày, hai sàn. Cả hạng mục vào một sàn, xếp theo vòng để trận nguồn đứng trước trận sau.
  const matches = await api(
    'GET',
    `/competition/admin/events/${event.id}/matches?published=1`,
  );
  const slots = ['Sàn 1', 'Sàn 2'].map((name, index) => ({
    day: 1,
    name,
    start_time: SLOT_START_TIME,
    match_minutes: MATCH_MINUTES,
    rest_minutes: 0,
    delay_minutes: 0,
    max_matches: null,
    display_order: index,
    queue: [],
  }));
  const sizes = categories
    .map((category) => ({
      id: category.id,
      matches: matches.filter((match) => match.category_id === category.id),
    }))
    .sort((left, right) => right.matches.length - left.matches.length);
  for (const group of sizes) {
    const target = slots.reduce((least, slot) =>
      slot.queue.length < least.queue.length ? slot : least,
    );
    target.queue.push(...group.matches);
  }
  for (const slot of slots) {
    slot.queue = slot.queue
      .sort(
        (left, right) =>
          left.category_id - right.category_id ||
          left.round_number - right.round_number ||
          left.id - right.id,
      )
      .map((match) => match.id);
  }
  const board = { days: [{ day: 1, date: eventDay }], slots };
  const saved = await api(
    'PUT',
    `/competition/admin/events/${event.id}/schedule`,
    board,
  );
  if (saved.warnings.length > 0)
    throw new Error(
      `Lịch nháp có cảnh báo, không công bố:\n${saved.warnings.join('\n')}`,
    );
  const published = await api(
    'POST',
    `/competition/admin/events/${event.id}/schedule/publish`,
    { board: { days: board.days, slots: saved.slots }, scope: 'all', day: 1 },
  );
  console.log(`+ Lịch đã công bố: ${published.written} trận, 2 sàn, ngày 1.`);

  // Bước 6: trọng tài. Dùng hồ sơ có sẵn; thiếu thì tạo thêm. Đơn vị lấy từ đoàn của VĐV để có người cùng đơn vị với VĐV.
  const clubIds = [
    ...new Set(categories.flatMap((c) => c.athletes.map((a) => a.club_id))),
  ];
  const candidates = (
    await api('GET', `/competition/admin/events/${event.id}/referee-candidates`)
  ).filter((referee) => !referee.in_event);
  const referees = candidates.slice(0, REFEREE_COUNT).map((r) => r.id);
  for (let index = referees.length; index < REFEREE_COUNT; index++) {
    // Người thứ 12 cố ý không có đơn vị để thử trường hợp chưa có đơn vị.
    const hasClub = index !== REFEREE_COUNT - 1;
    const created = await api('POST', '/competition/admin/referees', {
      name: `Trọng tài thử ${stamp}-${index + 1}`,
      ...(hasClub ? { club_id: clubIds[index % clubIds.length] } : {}),
      level: 'Quốc gia',
      nationality: 'Việt Nam',
      birth_year: 1985 + index,
    });
    referees.push(created.id);
  }
  const added = await api(
    'POST',
    `/competition/admin/events/${event.id}/referees`,
    {
      picks: referees.map((refereeId, index) => ({
        referee_id: refereeId,
        is_neutral: index % 6 === 0, // vài người trung lập
        note: '',
      })),
    },
  );
  if (added.failed.length > 0)
    console.log(`! Không thêm được: ${JSON.stringify(added.failed)}`);
  console.log(`+ ${added.added.length} trọng tài vào giải.`);

  const schedule = await api(
    'GET',
    `/competition/admin/events/${event.id}/schedule`,
  );

  const placed = await api(
    'GET',
    `/competition/admin/events/${event.id}/matches?published=1`,
  );
  console.table(
    schedule.slots.map((slot) => ({
      Sàn: slot.name,
      Trận: placed.filter((match) => match.slot_id === slot.id).length,
      'Chưa đấu': placed.filter(
        (match) => match.slot_id === slot.id && match.status === 'SCHEDULED',
      ).length,
    })),
  );
  console.log(
    `Xong. Vào CMS → chọn giải "${event.name}" (id ${event.id}) → Phân công → Ngày 1.`,
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
