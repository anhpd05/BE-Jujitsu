// Xếp lịch 3 ngày và nhập kết quả cho giải Đại hội (id 9) như BTC thao tác trên CMS, chỉ qua API admin: khóa danh sách,
// bốc thăm (tách VĐV cùng đoàn) và công bố sơ đồ loại trực tiếp; ngày 1 đánh các vòng tới hết tứ kết, ngày 2 bán kết,
// ngày 3 chung kết (không tranh hạng 3); công bố lịch cả giải rồi ghi kết quả từng ngày theo hàng chờ.
//   npx nx run-many -t serve -p identity gateway competition   (cửa sổ khác; DB là DB chung trên VPS)
//   node scripts/competition-demo-schedule.mjs
// Chạy sau scripts/competition-demo-data.mjs. Chạy lại không tạo trùng: nội dung đã có sơ đồ thì không bốc lại, lịch đã
// công bố thì không xếp lại, trận đã có kết quả thì bỏ qua. Dữ liệu để lại cho cả nhóm xem.
import { readFileSync } from 'node:fs';

const API_URL = process.env.API_URL ?? 'http://localhost:3100/api';
const ENV_FILE = process.env.ENV_FILE ?? 'apps/identity/.env';
const EVENT_ID = 9;
const EVENT_NAME =
  'Đại hội Thể thao toàn quốc lần thứ X năm 2026 - Môn Jujitsu';
// Seed cố định cộng id trận: chạy lại ra đúng kết quả cũ cho trận chưa ghi.
const RESULT_SEED = 20261122;
const MATCH_MINUTES = 15;

// Sàn của từng ngày (như lịch ViMMA: 15 phút mỗi trận). Nhóm nội dung chung VĐV được chia đều vào các sàn trong ngày.
const SLOT_PLAN = [
  { day: 1, name: 'Sàn 1 - Buổi Chiều', start_time: '14:30' },
  { day: 1, name: 'Sàn 2 - Buổi Chiều', start_time: '14:30' },
  { day: 1, name: 'Sàn 1 - Buổi Tối', start_time: '19:30' },
  { day: 1, name: 'Sàn 2 - Buổi Tối', start_time: '19:30' },
  { day: 2, name: 'Sàn 1 - Buổi Chiều', start_time: '14:30' },
  { day: 2, name: 'Sàn 2 - Buổi Chiều', start_time: '14:30' },
  { day: 3, name: 'Sàn 1 - Buổi Tối', start_time: '19:00' },
  { day: 3, name: 'Sàn 2 - Buổi Tối', start_time: '19:00' },
];

// Cách thắng theo loại hình, kèm thời gian một hiệp (JJIF: Jiu-Jitsu 6 phút, Fighting 3 phút).
const RESULT_PROFILES = {
  JIU_JITSU: {
    seconds: 360,
    mix: [
      ['SUBMISSION', 0.5],
      ['DECISION', 0.45],
      ['WALKOVER', 0.05],
    ],
  },
  FIGHTING: {
    seconds: 180,
    mix: [
      ['DECISION', 0.55],
      ['SUBMISSION', 0.3],
      ['TKO', 0.1],
      ['WALKOVER', 0.05],
    ],
  },
};
const SUBMISSIONS = [
  'Khóa tay armbar',
  'Siết cổ sau (rear naked choke)',
  'Siết cổ tam giác (triangle choke)',
  'Khóa vai kimura',
  'Siết cổ guillotine',
  'Khóa chân thẳng (straight ankle lock)',
  'Khóa tay americana',
];
const GI_SUBMISSIONS = ['Siết cổ bằng cổ áo (cross collar choke)'];
const WALKOVERS = [
  'Đối thủ không có mặt khi gọi tên',
  'Đối thủ bỏ cuộc do chấn thương ở trận trước',
];

// PRNG mulberry32 có seed (cùng thuật toán với scripts/competition-demo-data.mjs).
function createSeededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (random, items) => items[Math.floor(random() * items.length)];
const between = (random, min, max) =>
  min + Math.floor(random() * (max - min + 1));
const formatClock = (seconds) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

function pickWeighted(random, mix) {
  let roll = random();
  for (const [value, weight] of mix) {
    roll -= weight;
    if (roll < 0) return value;
  }
  return mix[mix.length - 1][0];
}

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

// Ngày YYYY-MM-DD (giờ VN) của lúc bắt đầu giải cộng `offset` ngày.
function eventDate(startTime, offset) {
  const date = new Date(new Date(startTime).getTime() + offset * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}

// Ngày thi đấu của trận loại trực tiếp: chung kết ngày 3, bán kết ngày 2, các vòng trước ngày 1.
function matchDay(match) {
  const fromFinal = match.bracket_rounds - match.round_number;
  return fromFinal === 0 ? 3 : fromFinal === 1 ? 2 : 1;
}

// Gom nội dung có chung VĐV (thi 2 loại hình) thành nhóm: cả nhóm vào cùng một sàn mỗi ngày để VĐV không có hai trận
// chồng giờ ở hai sàn.
function groupLinkedCategories(categoryIds, registrations) {
  const parent = new Map(categoryIds.map((id) => [id, id]));
  const find = (id) => {
    while (parent.get(id) !== id) id = parent.get(id);
    return id;
  };
  const firstCategoryByAthlete = new Map();
  for (const registration of registrations) {
    const categoryId = registration.category.id;
    if (!parent.has(categoryId)) continue;
    const key = `${registration.club.id}:${registration.athlete.cccd}`;
    const first = firstCategoryByAthlete.get(key);
    if (first === undefined) firstCategoryByAthlete.set(key, categoryId);
    else parent.set(find(categoryId), find(first));
  }
  const groups = new Map();
  for (const id of categoryIds) {
    const root = find(id);
    groups.set(root, [...(groups.get(root) ?? []), id]);
  }
  return [...groups.values()];
}

// Bảng xếp sàn 3 ngày: mỗi ngày chia nhóm nội dung vào các sàn (nhóm nhiều trận trước, vào sàn đang ít trận nhất);
// trong sàn xếp theo nội dung, vòng, vị trí nhánh.
function buildBoard(event, matches, groups) {
  const days = [1, 2, 3].map((day) => ({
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
    const dayMatches = matches.filter((match) => matchDay(match) === day);
    const sized = groups
      .map((categoryIds) => ({
        categoryIds,
        matches: dayMatches.filter((match) =>
          categoryIds.includes(match.category_id),
        ),
      }))
      .filter((group) => group.matches.length > 0)
      .sort((left, right) => right.matches.length - left.matches.length);
    for (const group of sized) {
      const target = daySlots.reduce((least, slot) =>
        slot.queue.length < least.queue.length ? slot : least,
      );
      target.queue.push(...group.matches);
    }
    for (const slot of daySlots) {
      slot.queue = slot.queue
        .sort(
          (left, right) =>
            left.category_id - right.category_id ||
            left.round_number - right.round_number ||
            left.id - right.id,
        )
        .map((match) => match.id);
    }
  }
  return { days, slots };
}

// Kết quả của một trận theo loại hình; seed theo id trận.
function buildResult(match) {
  const random = createSeededRandom(RESULT_SEED + match.id);
  const isFighting = match.category_name.startsWith('Fighting');
  const profile = isFighting
    ? RESULT_PROFILES.FIGHTING
    : RESULT_PROFILES.JIU_JITSU;
  const win_corner = random() < 0.5 ? 'RED' : 'BLUE';
  const result_type = pickWeighted(random, profile.mix);
  if (result_type === 'WALKOVER')
    return {
      win_corner,
      result_type,
      finish_round: null,
      finish_time: null,
      description: pick(random, WALKOVERS),
    };
  if (result_type === 'DECISION') {
    const winner = isFighting ? between(random, 8, 24) : between(random, 2, 14);
    const loser = between(random, 0, winner - 1);
    return {
      win_corner,
      result_type,
      finish_round: 1,
      finish_time: formatClock(profile.seconds),
      description: `Thắng điểm ${winner}-${loser}`,
    };
  }
  const finish_time = formatClock(between(random, 20, profile.seconds - 10));
  const techniques = match.category_name.includes('Gi ')
    ? [...SUBMISSIONS, ...GI_SUBMISSIONS]
    : SUBMISSIONS;
  return {
    win_corner,
    result_type,
    finish_round: 1,
    finish_time,
    description:
      result_type === 'TKO'
        ? `Trọng tài dừng trận ở ${finish_time}, đối thủ không thể tiếp tục`
        : `${pick(random, techniques)} ở ${finish_time}`,
  };
}

// Công bố lịch cả giải. Gateway cắt request sau 10 giây (504) nhưng competition vẫn ghi xong (DB qua Tailscale, 125
// trận mất khoảng 25 giây): gặp 504 thì chờ tới khi lịch có lúc công bố.
async function publishSchedule(body) {
  try {
    const published = await api(
      'POST',
      `/competition/admin/events/${EVENT_ID}/schedule/publish`,
      body,
    );
    console.log(
      `Công bố lịch: ${published.written} trận, đánh lại số ${published.renumbered} trận.`,
    );
    return;
  } catch (error) {
    if (!error.message.includes('→ 504')) throw error;
  }
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const schedule = await api(
      'GET',
      `/competition/admin/events/${EVENT_ID}/schedule`,
    );
    if (schedule.published_at) {
      console.log('Công bố lịch xong (gateway đã cắt chờ ở 10 giây).');
      return;
    }
  }
  throw new Error('Công bố lịch quá 150 giây vẫn chưa xong');
}

async function main() {
  const login = await api('POST', '/identity/admin/auth/login', {
    email: readEnvValue('SEED_SUPER_ADMIN_EMAIL'),
    password: readEnvValue('SEED_SUPER_ADMIN_PASSWORD'),
  });
  accessToken = login.access_token;

  const event = await api('GET', `/competition/admin/events/${EVENT_ID}`);
  if (event.name !== EVENT_NAME)
    throw new Error(
      `Giải ${EVENT_ID} là "${event.name}", không phải giải Đại hội`,
    );

  // Sơ đồ: nội dung cá nhân có từ 2 hồ sơ đã duyệt; chưa khóa thì khóa, chưa bốc thì bốc, nháp thì công bố.
  const registrations = (
    await api('GET', `/competition/admin/events/${EVENT_ID}/registrations`)
  ).filter((registration) => registration.status === 'CONFIRMED');
  const categories = (
    await api('GET', `/competition/admin/events/${EVENT_ID}/categories`)
  ).filter(
    (category) =>
      category.type === 'INDIVIDUAL' &&
      registrations.filter(
        (registration) => registration.category.id === category.id,
      ).length >= 2,
  );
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

  // Lịch: chưa công bố thì xếp, kiểm cảnh báo (chồng giờ, trận nguồn) rồi công bố cả giải.
  const schedule = await api(
    'GET',
    `/competition/admin/events/${EVENT_ID}/schedule`,
  );
  if (schedule.published_at) {
    console.log('Lịch đã công bố, không xếp lại.');
  } else {
    const categoryIds = categories.map((category) => category.id);
    const matches = (
      await api(
        'GET',
        `/competition/admin/events/${EVENT_ID}/matches?published=1`,
      )
    ).filter((match) => categoryIds.includes(match.category_id));
    const board = buildBoard(
      event,
      matches,
      groupLinkedCategories(categoryIds, registrations),
    );
    const saved = await api(
      'PUT',
      `/competition/admin/events/${EVENT_ID}/schedule`,
      board,
    );
    if (saved.warnings.length > 0)
      throw new Error(
        `Lịch nháp có cảnh báo, không công bố:\n${saved.warnings.join('\n')}`,
      );
    await publishSchedule({
      board: { days: board.days, slots: saved.slots },
      scope: 'all',
      day: 1,
    });
  }

  // Kết quả: từng ngày, theo thứ tự sàn và hàng chờ; đọc lại trận mỗi ngày vì người thắng vừa vào vòng sau.
  const slotOrder = new Map(
    (
      await api('GET', `/competition/admin/events/${EVENT_ID}/schedule`)
    ).slots.map((slot) => [slot.id, slot.display_order]),
  );
  for (const day of [1, 2, 3]) {
    const dayMatches = (
      await api(
        'GET',
        `/competition/admin/events/${EVENT_ID}/matches?published=1`,
      )
    )
      .filter((match) => match.day === day)
      .sort(
        (left, right) =>
          slotOrder.get(left.slot_id) - slotOrder.get(right.slot_id) ||
          left.queue_position - right.queue_position,
      );
    let recorded = 0;
    for (const match of dayMatches) {
      if (match.status === 'FINISHED') continue;
      await api(
        'PUT',
        `/competition/admin/matches/${match.id}/result`,
        buildResult(match),
      );
      recorded++;
    }
    console.log(
      `Ngày ${day}: ${dayMatches.length} trận, ghi kết quả ${recorded} trận.`,
    );
  }

  // Tổng kết: lịch từng sàn và nhà vô địch từng nội dung.
  const matches = await api(
    'GET',
    `/competition/admin/events/${EVENT_ID}/matches?published=1`,
  );
  const finalSchedule = await api(
    'GET',
    `/competition/admin/events/${EVENT_ID}/schedule`,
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
  const champions = [];
  for (const category of categories) {
    const bracket = await api(
      'GET',
      `/competition/admin/categories/${category.id}/bracket`,
    );
    champions.push({
      'Nội dung': category.name,
      'Vô địch': bracket.champion
        ? `${bracket.champion.name} (${bracket.champion.club})`
        : '—',
    });
  }
  console.table(champions);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
