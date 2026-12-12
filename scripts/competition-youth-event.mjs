// Nạp "Giải vô địch trẻ Jujitsu toàn quốc 2026" lên DB chung qua API admin (như BTC thao tác): loại hình Fighting trẻ
// 2 hiệp × 3 phút, 10 nội dung (5 nam, 5 nữ, 15–17 tuổi), 80 VĐV mới (8 mỗi nội dung, 8 đoàn khác nhau), hồ sơ đã duyệt;
// 21 trọng tài mới của 15 đoàn: 15 người vào giải này, 6 người vào giải Đại hội (id 9). Tên người là tên bịa theo seed
// cố định, chạy lại không tạo trùng (tìm theo mã, tên trước khi tạo). Sơ đồ và lịch làm ở bước sau.
//   cd BE-Jujitsu && node scripts/competition-youth-event.mjs   (API_URL mặc định là API deployed)
// Admin lấy từ SEED_SUPER_ADMIN_* trong apps/identity/.env, không in ra.
import { readFileSync } from 'node:fs';

const API_URL = process.env.API_URL ?? 'https://api.anhpddev.com/api';
const ENV_FILE = 'apps/identity/.env';
const SEED = 20261212;
const DAI_HOI_EVENT_ID = 9;

const DISCIPLINE = {
  code: 'FIGHTING_YOUTH',
  name: 'Fighting trẻ (2 hiệp × 3 phút)',
  short_code: 'FY',
  description: 'Fighting lứa trẻ 15–17 tuổi: 2 hiệp, mỗi hiệp 3 phút.',
  round_count: 2,
  round_seconds: 180,
};
const EVENT = {
  name: 'Giải vô địch trẻ Jujitsu toàn quốc 2026',
  start_time: '2026-12-12T01:00:00.000Z', // 08:00 giờ Việt Nam
  location_name: 'Nhà thi đấu Phú Thọ',
  location_address: '1 Lữ Gia, Phường Phú Thọ, TP. Hồ Chí Minh',
  is_public: true,
  registration_open_at: '2026-11-20T01:00:00.000Z',
  registration_close_at: '2026-12-10T16:59:00.000Z',
};
const AGE = { age_min: 15, age_max: 17 };
const WEIGHTS = {
  M: ['50', '55', '60', '66', '73'],
  F: ['44', '48', '52', '57', '63'],
};
const PER_CATEGORY = 8;
// Mã tỉnh 3 số đầu CCCD theo đoàn; Quân đội, Công an lấy ngẫu nhiên trong danh sách.
const PROVINCE = {
  HNO: ['001'],
  HCM: ['079'],
  CTH: ['092'],
  DNA: ['048'],
  HPH: ['031'],
  AGI: ['089'],
  BNI: ['027'],
  DNI: ['075'],
  HUE: ['046'],
  KHO: ['056'],
  NAN: ['040'],
  QNI: ['022'],
  THO: ['038'],
  QDO: ['001', '079', '040', '038', '036'],
  CAN: ['001', '079', '031', '048', '034'],
};
const CLUB_ORDER = Object.keys(PROVINCE);
const DAI_HOI_REFEREE_CLUBS = ['HNO', 'HCM', 'DNA', 'QDO', 'CAN', 'HUE'];
const REFEREE_LEVELS = ['Quốc tế', 'Quốc gia', 'Quốc gia', 'Cấp 1', 'Cấp 1'];

const FAMILY = [
  'Nguyễn',
  'Trần',
  'Lê',
  'Phạm',
  'Hoàng',
  'Huỳnh',
  'Phan',
  'Vũ',
  'Võ',
  'Đặng',
  'Bùi',
  'Đỗ',
  'Hồ',
  'Ngô',
  'Dương',
  'Lý',
  'Đinh',
  'Trịnh',
  'Mai',
  'Lương',
];
const MIDDLE = {
  M: [
    'Văn',
    'Đức',
    'Minh',
    'Quốc',
    'Hữu',
    'Thành',
    'Gia',
    'Anh',
    'Hoàng',
    'Công',
  ],
  F: [
    'Thị',
    'Ngọc',
    'Thu',
    'Thanh',
    'Khánh',
    'Bảo',
    'Minh',
    'Phương',
    'Mai',
    'Hoài',
  ],
};
const GIVEN = {
  M: [
    'An',
    'Bảo',
    'Cường',
    'Dũng',
    'Duy',
    'Hải',
    'Hiếu',
    'Hoàng',
    'Huy',
    'Khang',
    'Khoa',
    'Kiên',
    'Long',
    'Lâm',
    'Minh',
    'Nam',
    'Nghĩa',
    'Phát',
    'Phúc',
    'Quân',
    'Sơn',
    'Tài',
    'Thắng',
    'Thịnh',
    'Trung',
    'Tuấn',
    'Vinh',
    'Việt',
  ],
  F: [
    'Anh',
    'Chi',
    'Diệp',
    'Giang',
    'Hà',
    'Hân',
    'Hằng',
    'Hương',
    'Lan',
    'Linh',
    'Ly',
    'My',
    'Nga',
    'Ngân',
    'Nhi',
    'Như',
    'Oanh',
    'Phương',
    'Quyên',
    'Tâm',
    'Thảo',
    'Trang',
    'Trâm',
    'Uyên',
    'Vy',
    'Yến',
  ],
};

// PRNG mulberry32 có seed: lần chạy nào cũng ra cùng tên, ngày sinh, CCCD.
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
const random = createSeededRandom(SEED);
const pick = (list) => list[Math.floor(random() * list.length)];
const digits = (count) =>
  Array.from({ length: count }, () => Math.floor(random() * 10)).join('');
const pad2 = (value) => String(value).padStart(2, '0');
const usedNames = new Set();
function personName(gender) {
  for (;;) {
    const family = pick(FAMILY);
    const middle = pick(MIDDLE[gender]);
    const givenIndex = Math.floor(random() * GIVEN[gender].length);
    // Tên đệm trùng tên (vd. "Phương Phương") thì lấy tên kế trong danh sách, không rút thêm số ngẫu nhiên để các tên
    // khác giữ nguyên giữa các lần chạy.
    const given =
      GIVEN[gender][
        GIVEN[gender][givenIndex] === middle
          ? (givenIndex + 1) % GIVEN[gender].length
          : givenIndex
      ];
    const name = `${family} ${middle} ${given}`;
    if (!usedNames.has(name)) {
      usedNames.add(name);
      return name;
    }
  }
}

// Kế hoạch cố định: nội dung thứ i, suất j → đoàn (8i + j) mod 15, nên 8 VĐV một nội dung thuộc 8 đoàn khác nhau.
function buildPlan() {
  const categories = ['M', 'F'].flatMap((gender) =>
    WEIGHTS[gender].map((weight) => {
      const label = gender === 'M' ? 'Nam' : 'Nữ';
      return {
        gender,
        weight,
        name: `Fighting trẻ ${label} ${weight}kg`,
        code: `FY-${gender === 'M' ? 'NAM' : 'NU'}${weight}`,
      };
    }),
  );
  const athletes = categories.flatMap((category, i) =>
    Array.from({ length: PER_CATEGORY }, (_, j) => {
      const club = CLUB_ORDER[(i * PER_CATEGORY + j) % CLUB_ORDER.length];
      const year = 2009 + Math.floor(random() * 3); // 15–17 tuổi theo năm 2026 của giải
      const centuryCode = 2 + (category.gender === 'F' ? 1 : 0);
      return {
        category: category.code,
        club,
        full_name: personName(category.gender),
        gender: category.gender,
        dob: `${year}-${pad2(1 + Math.floor(random() * 12))}-${pad2(1 + Math.floor(random() * 28))}`,
        cccd: `${pick(PROVINCE[club])}${centuryCode}${String(year).slice(2)}${digits(6)}`,
      };
    }),
  );
  const refereeClubs = [...CLUB_ORDER, ...DAI_HOI_REFEREE_CLUBS];
  const referees = refereeClubs.map((club, index) => {
    const gender = random() < 0.75 ? 'M' : 'F';
    return {
      club,
      event: index < CLUB_ORDER.length ? 'youth' : 'daihoi',
      name: personName(gender),
      level: pick(REFEREE_LEVELS),
      birth_year: 1972 + Math.floor(random() * 22),
    };
  });
  return { categories, athletes, referees };
}

function readEnvValue(key) {
  const line = readFileSync(ENV_FILE, 'utf8')
    .split(/\r?\n/)
    .find((row) => row.startsWith(`${key}=`));
  if (!line) throw new Error(`Thiếu ${key} trong ${ENV_FILE}`);
  return line.slice(key.length + 1).replace(/^(["'])(.*)\1$/, '$2');
}

let token = '';
// Gọi API qua gateway; 503 thoáng qua (gateway kiểm health) thì thử lại vài lần, lỗi khác ném kèm body của BE.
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

async function main() {
  const plan = buildPlan();
  token = (
    await api('POST', '/identity/admin/auth/login', {
      email: readEnvValue('SEED_SUPER_ADMIN_EMAIL'),
      password: readEnvValue('SEED_SUPER_ADMIN_PASSWORD'),
    })
  ).access_token;

  const clubs = items(await api('GET', '/competition/admin/clubs'));
  const clubId = new Map(
    clubs.map((club) => [club.short_name.toUpperCase(), club.id]),
  );
  const missing = CLUB_ORDER.filter((code) => !clubId.has(code));
  if (missing.length) throw new Error(`Không thấy đoàn: ${missing.join(', ')}`);

  let discipline = (await api('GET', '/competition/admin/disciplines')).find(
    (d) => d.code === DISCIPLINE.code,
  );
  if (!discipline) {
    discipline = await api('POST', '/competition/admin/disciplines', {
      ...DISCIPLINE,
      is_active: true,
    });
    console.log(`+ Loại hình ${discipline.id} ${discipline.name}`);
  }

  let event = items(
    await api(
      'GET',
      `/competition/admin/events?limit=100&search=${encodeURIComponent(EVENT.name)}`,
    ),
  ).find((e) => e.name === EVENT.name);
  if (!event) {
    event = await api('POST', '/competition/admin/events', EVENT);
    console.log(`+ Giải ${event.id} ${event.name}`);
  }

  // Nội dung: tạo theo lô từng giới tính, bỏ dòng đã có (so mã).
  const existingCodes = new Set(
    items(
      await api('GET', `/competition/admin/events/${event.id}/categories`),
    ).map((c) => c.code),
  );
  for (const gender of ['M', 'F']) {
    const rows = plan.categories.filter(
      (c) => c.gender === gender && !existingCodes.has(c.code),
    );
    if (!rows.length) continue;
    const result = await api(
      'POST',
      `/competition/admin/events/${event.id}/categories/bulk`,
      {
        discipline_id: discipline.id,
        gender,
        ...AGE,
        type: 'INDIVIDUAL',
        bracket_type: 'SINGLE_ELIMINATION',
        max_participants: PER_CATEGORY,
        rows: rows.map(({ name, code, weight }) => ({
          name,
          code,
          weight_class: weight,
        })),
      },
    );
    if (result.failed.length)
      throw new Error(`Tạo nội dung lỗi: ${JSON.stringify(result.failed)}`);
    console.log(`+ ${rows.length} nội dung ${gender === 'M' ? 'nam' : 'nữ'}`);
  }
  const categoryByCode = new Map(
    items(
      await api('GET', `/competition/admin/events/${event.id}/categories`),
    ).map((c) => [c.code, c]),
  );

  // VĐV: tìm theo (đoàn, họ tên) trước khi tạo; rồi đăng ký vào nội dung và duyệt.
  const rosterByClub = new Map();
  const registrations = items(
    await api('GET', `/competition/admin/events/${event.id}/registrations`),
  );
  // Hồ sơ trả bản chụp VĐV (không có id): nhận ra theo nội dung + đoàn + họ tên.
  const registered = new Set(
    registrations.map(
      (r) => `${r.category.id}:${r.club.id}:${r.athlete.full_name}`,
    ),
  );
  let createdAthletes = 0;
  let createdEntries = 0;
  for (const athlete of plan.athletes) {
    const id = clubId.get(athlete.club);
    if (!rosterByClub.has(id))
      rosterByClub.set(
        id,
        items(
          await api(
            'GET',
            `/competition/admin/athletes?club_id=${id}&limit=100&page=1`,
          ),
        ),
      );
    // Cùng họ tên và ngày sinh mới coi là một người (đoàn có thể đã có VĐV trùng tên ở giải Đại hội).
    let row = rosterByClub
      .get(id)
      .find((a) => a.full_name === athlete.full_name && a.dob === athlete.dob);
    if (!row) {
      const { full_name, gender, dob, cccd } = athlete;
      row = await api('POST', '/competition/admin/athletes', {
        club_id: id,
        full_name,
        gender,
        dob,
        cccd,
        is_active: true,
      });
      rosterByClub.get(id).push(row);
      createdAthletes++;
    }
    const category = categoryByCode.get(athlete.category);
    if (registered.has(`${category.id}:${id}:${row.full_name}`)) continue;
    const registration = await api(
      'POST',
      `/competition/admin/events/${event.id}/registrations/individual`,
      {
        category_id: category.id,
        athlete_id: row.id,
      },
    );
    if (registration.status !== 'CONFIRMED')
      await api(
        'POST',
        `/competition/admin/registrations/${registration.id}/approve`,
      );
    createdEntries++;
  }
  console.log(`+ ${createdAthletes} VĐV, ${createdEntries} hồ sơ đã duyệt`);

  // Trọng tài: hồ sơ gốc (tìm theo tên), rồi thêm vào giải; một trọng tài chỉ ở một giải chưa kết thúc.
  const refereeRows = items(await api('GET', '/competition/admin/referees'));
  const refereeId = new Map(refereeRows.map((r) => [r.name, r.id]));
  for (const referee of plan.referees) {
    if (refereeId.has(referee.name)) continue;
    const { name, level, birth_year, club } = referee;
    const created = await api('POST', '/competition/admin/referees', {
      name,
      level,
      nationality: 'Việt Nam',
      birth_year,
      club_id: clubId.get(club),
    });
    refereeId.set(name, created.id);
  }
  for (const [target, eventId] of [
    ['youth', event.id],
    ['daihoi', DAI_HOI_EVENT_ID],
  ]) {
    const inEvent = new Set(
      items(
        await api('GET', `/competition/admin/events/${eventId}/referees`),
      ).map((r) => r.referee_id),
    );
    const picks = plan.referees
      .filter((r) => r.event === target && !inEvent.has(refereeId.get(r.name)))
      .map((r) => ({ referee_id: refereeId.get(r.name), is_neutral: false }));
    if (!picks.length) continue;
    const result = await api(
      'POST',
      `/competition/admin/events/${eventId}/referees`,
      { picks },
    );
    if (result.failed.length)
      throw new Error(
        `Thêm trọng tài vào giải ${eventId} lỗi: ${JSON.stringify(result.failed)}`,
      );
    console.log(`+ ${picks.length} trọng tài vào giải ${eventId}`);
  }

  // Tổng kết theo nội dung.
  const finalRegs = items(
    await api('GET', `/competition/admin/events/${event.id}/registrations`),
  );
  console.table(
    plan.categories.map((c) => {
      const rows = finalRegs.filter(
        (r) => r.category.id === categoryByCode.get(c.code).id,
      );
      return {
        'Nội dung': c.name,
        'Đã duyệt': rows.filter((r) => r.status === 'CONFIRMED').length,
        Đoàn: new Set(rows.map((r) => r.club.id)).size,
      };
    }),
  );
  console.log(
    JSON.stringify({ eventId: event.id, disciplineId: discipline.id }),
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
