// Nạp dữ liệu demo cho giải Đại hội (id 9) như BTC thao tác trên CMS, chỉ qua API admin: thêm 9 đoàn và 82 VĐV,
// đăng ký VĐV đủ điều kiện của 15 đoàn vào nội dung cá nhân, duyệt 120 VĐV, để 6 VĐV chờ duyệt và từ chối 2.
//   npx nx run-many -t serve -p identity gateway competition   (cửa sổ khác; DB là DB chung trên VPS)
//   node scripts/competition-demo-data.mjs
// Chạy lại không tạo trùng: đoàn theo tên viết tắt, VĐV theo CCCD trong đoàn, VĐV đã có hồ sơ trong giải thì bỏ qua.
// Tài khoản admin lấy từ SEED_SUPER_ADMIN_* trong apps/identity/.env, không in ra. Dữ liệu để lại cho cả nhóm xem.
import { readFileSync } from 'node:fs';

const API_URL = process.env.API_URL ?? 'http://localhost:3100/api';
const ENV_FILE = process.env.ENV_FILE ?? 'apps/identity/.env';
const EVENT_ID = 9;
const EVENT_NAME =
  'Đại hội Thể thao toàn quốc lần thứ X năm 2026 - Môn Jujitsu';
// 6 đoàn đã có trên DB chung; VĐV của các đoàn này được đăng ký và duyệt hết (trừ người không đủ điều kiện).
const EXISTING_CLUB_SHORT_NAMES = ['HNO', 'HCM', 'CTH', 'DNA', 'HPH', 'AGI'];
// Seed cố định: chạy lần nào cũng ra cùng họ tên, ngày sinh, CCCD (dựa vào đó để chạy lại không tạo trùng).
const ROSTER_SEED = 20261209;
const PLAN_SEED = 20261122;
// Tỉ lệ VĐV thi thêm loại hình thứ hai (cùng hạng cân), và số hồ sơ tối đa của nội dung để còn nhận người thi thêm.
const SECOND_ENTRY_RATE = 0.3;
const SECOND_ENTRY_CAP = 9;

// Đoàn mới; `last` là kết quả của VĐV cuối danh sách đoàn (chờ duyệt hoặc bị từ chối), các VĐV khác được duyệt.
// `provinces` là mã tỉnh đầu số CCCD (quê VĐV); đoàn ngành có VĐV nhiều tỉnh.
const NEW_CLUBS = [
  {
    name: 'Đoàn Quân đội',
    short_name: 'QDO',
    city: 'Hà Nội',
    size: 11,
    last: 'pending',
    provinces: ['001', '038', '040', '034', '036', '031'],
  },
  {
    name: 'Đoàn Công an nhân dân',
    short_name: 'CAN',
    city: 'Hà Nội',
    size: 11,
    last: 'pending',
    provinces: ['001', '079', '027', '022', '040', '056'],
  },
  {
    name: 'Đoàn Huế',
    short_name: 'HUE',
    city: 'Huế',
    size: 8,
    last: 'rejected',
    provinces: ['046'],
  },
  {
    name: 'Đoàn Quảng Ninh',
    short_name: 'QNI',
    city: 'Quảng Ninh',
    size: 8,
    last: null,
    provinces: ['022'],
  },
  {
    name: 'Đoàn Nghệ An',
    short_name: 'NAN',
    city: 'Nghệ An',
    size: 9,
    last: 'pending',
    provinces: ['040'],
  },
  {
    name: 'Đoàn Khánh Hòa',
    short_name: 'KHO',
    city: 'Khánh Hòa',
    size: 8,
    last: 'rejected',
    provinces: ['056'],
  },
  {
    name: 'Đoàn Đồng Nai',
    short_name: 'DNI',
    city: 'Đồng Nai',
    size: 9,
    last: 'pending',
    provinces: ['075'],
  },
  {
    name: 'Đoàn Bắc Ninh',
    short_name: 'BNI',
    city: 'Bắc Ninh',
    size: 9,
    last: 'pending',
    provinces: ['027'],
  },
  {
    name: 'Đoàn Thanh Hóa',
    short_name: 'THO',
    city: 'Thanh Hóa',
    size: 9,
    last: 'pending',
    provinces: ['038'],
  },
];

// Cân nặng thật của VĐV (DB không lưu) chia thành dải; mỗi dải ứng với một hạng cân ở từng loại hình (theo mã loại hình).
// Loại hình không có trong dải = không có hạng cân hợp (vd. nữ 58–63kg không có nội dung Fighting).
const WEIGHT_BANDS = {
  F: [
    { JJ_GI: '48', JJ_NOGI: '45', FIGHTING: '48' }, // ≤ 45kg
    { JJ_GI: '48', JJ_NOGI: '52', FIGHTING: '48' }, // 46–48kg
    { JJ_GI: '52', JJ_NOGI: '52', FIGHTING: '52' }, // 49–52kg
    { JJ_GI: '57', JJ_NOGI: '70', FIGHTING: '57' }, // 53–57kg
    { JJ_GI: '63', JJ_NOGI: '70' }, // 58–63kg
    { JJ_GI: '+63', JJ_NOGI: '70', FIGHTING: '+63' }, // 64–70kg
    { JJ_GI: '+63', FIGHTING: '+63' }, // > 70kg
  ],
  M: [
    { JJ_GI: '62', JJ_NOGI: '56', FIGHTING: '62' }, // ≤ 56kg
    { JJ_GI: '62', JJ_NOGI: '69', FIGHTING: '62' }, // 57–62kg
    { JJ_GI: '69', JJ_NOGI: '69', FIGHTING: '69' }, // 63–69kg
    { JJ_GI: '77', FIGHTING: '77' }, // 70–77kg
    { JJ_GI: '85' }, // 78–85kg
    { JJ_GI: '+85', FIGHTING: '+85' }, // > 85kg
  ],
};

const FAMILY_NAMES = [
  'Nguyễn',
  'Nguyễn',
  'Nguyễn',
  'Trần',
  'Trần',
  'Lê',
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
  'Cao',
];
const MIDDLE_NAMES = {
  M: [
    'Văn',
    'Đức',
    'Minh',
    'Quốc',
    'Hoàng',
    'Thanh',
    'Hữu',
    'Gia',
    'Tuấn',
    'Công',
    'Trọng',
    'Xuân',
  ],
  F: [
    'Thị',
    'Ngọc',
    'Thu',
    'Thanh',
    'Minh',
    'Phương',
    'Bảo',
    'Khánh',
    'Mai',
    'Hồng',
    'Diệu',
    'Thùy',
  ],
};
const GIVEN_NAMES = {
  M: [
    'Anh',
    'Bảo',
    'Cường',
    'Dũng',
    'Duy',
    'Hải',
    'Hiếu',
    'Huy',
    'Khang',
    'Khánh',
    'Kiên',
    'Long',
    'Lâm',
    'Nam',
    'Nghĩa',
    'Phong',
    'Phúc',
    'Quân',
    'Sơn',
    'Tài',
    'Thắng',
    'Tiến',
    'Trung',
    'Tùng',
    'Việt',
    'Vinh',
    'Đạt',
    'Hưng',
    'Thịnh',
    'Toàn',
  ],
  F: [
    'An',
    'Anh',
    'Chi',
    'Diệp',
    'Giang',
    'Hà',
    'Hạnh',
    'Hằng',
    'Hoa',
    'Hương',
    'Lan',
    'Linh',
    'Ly',
    'Mai',
    'My',
    'Ngân',
    'Nhi',
    'Nhung',
    'Oanh',
    'Phương',
    'Quỳnh',
    'Thảo',
    'Trang',
    'Trinh',
    'Uyên',
    'Vy',
    'Yến',
    'Tâm',
  ],
};
const PHONE_PREFIXES = [
  '090',
  '091',
  '093',
  '094',
  '096',
  '097',
  '098',
  '086',
  '088',
  '035',
  '038',
];

// PRNG mulberry32 có seed (cùng thuật toán với bộ test bốc thăm).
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
const digits = (random, count) =>
  Array.from({ length: count }, () => Math.floor(random() * 10)).join('');
const pad2 = (value) => String(value).padStart(2, '0');

function shuffle(random, items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

// Họ tên tiếng Việt chưa dùng trong `usedNames` (thêm vào set).
function generateName(random, gender, usedNames) {
  for (;;) {
    const name = `${pick(random, FAMILY_NAMES)} ${pick(random, MIDDLE_NAMES[gender])} ${pick(random, GIVEN_NAMES[gender])}`;
    if (!usedNames.has(name)) {
      usedNames.add(name);
      return name;
    }
  }
}

// Danh sách đoàn mới kèm người liên hệ và VĐV; hàm thuần theo ROSTER_SEED nên lần chạy nào cũng giống nhau.
function buildRoster() {
  const random = createSeededRandom(ROSTER_SEED);
  const usedNames = new Set();
  return NEW_CLUBS.map((club) => {
    const contactGender = random() < 0.7 ? 'M' : 'F';
    const femaleCount =
      Math.floor(club.size / 2) +
      (club.size % 2 === 1 && random() < 0.5 ? 1 : 0);
    const genders = shuffle(random, [
      ...Array(femaleCount).fill('F'),
      ...Array(club.size - femaleCount).fill('M'),
    ]);
    const athletes = genders.map((gender, index) => {
      // Năm sinh 1994–2010, nghiêng về VĐV trẻ (đủ 16 tuổi theo năm 2026 của giải).
      const year = 2010 - Math.floor(Math.pow(random(), 1.6) * 17);
      const dob = `${year}-${pad2(1 + Math.floor(random() * 12))}-${pad2(1 + Math.floor(random() * 28))}`;
      // CCCD 12 số: mã tỉnh, mã giới tính + thế kỷ (nam 0/2, nữ 1/3), 2 số cuối năm sinh, 6 số ngẫu nhiên.
      const centuryCode = (year >= 2000 ? 2 : 0) + (gender === 'F' ? 1 : 0);
      const cccd = `${pick(random, club.provinces)}${centuryCode}${String(year).slice(2)}${digits(random, 6)}`;
      const outcome =
        index === club.size - 1 && club.last ? club.last : 'approve';
      return {
        full_name: generateName(random, gender, usedNames),
        gender,
        dob,
        cccd,
        outcome,
      };
    });
    return {
      ...club,
      contact_name: generateName(random, contactGender, usedNames),
      contact_phone: `${pick(random, PHONE_PREFIXES)}${digits(random, 7)}`,
      email: `doan.${club.short_name.toLowerCase()}@gmail.com`,
      athletes,
    };
  });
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

async function listClubAthletes(clubId) {
  const athletes = [];
  for (let page = 1; ; page++) {
    const result = await api(
      'GET',
      `/competition/admin/athletes?club_id=${clubId}&limit=100&page=${page}`,
    );
    athletes.push(...result.items);
    if (result.items.length === 0 || athletes.length >= result.total)
      return athletes;
  }
}

// Hồ sơ chưa gỡ của VĐV trong đoàn ở giải, nhóm theo athlete_id.
async function listClubEntries(clubId) {
  const rows = await api(
    'GET',
    `/competition/admin/events/${EVENT_ID}/clubs/${clubId}/athlete-entries`,
  );
  const entriesByAthlete = new Map();
  for (const row of rows.filter((entry) => !entry.removed)) {
    entriesByAthlete.set(row.athlete_id, [
      ...(entriesByAthlete.get(row.athlete_id) ?? []),
      row,
    ]);
  }
  return entriesByAthlete;
}

// Cùng luật với BE: đúng giới tính, tuổi = năm bắt đầu giải (giờ VN) − năm sinh, trong [age_min, age_max].
function isEligible(athlete, category, eventYear) {
  if (!athlete.is_active) return false;
  if (category.gender !== null && category.gender !== athlete.gender)
    return false;
  if (category.age_min === null && category.age_max === null) return true;
  if (!athlete.dob) return false;
  const age = eventYear - Number(athlete.dob.slice(0, 4));
  return (
    (category.age_min === null || age >= category.age_min) &&
    (category.age_max === null || age <= category.age_max)
  );
}

// Gắn mã loại hình và các dải cân vào từng nội dung cá nhân; nội dung trong dải mà không có, hoặc nội dung không thuộc
// dải nào, là giải đã đổi so với lúc viết script: dừng để sửa WEIGHT_BANDS.
function attachWeightBands(categories, disciplineCodeById) {
  const byKey = new Map();
  for (const category of categories) {
    category.discipline_code = disciplineCodeById.get(category.discipline_id);
    category.bands = [];
    byKey.set(
      `${category.discipline_code}|${category.gender}|${category.weight_class}`,
      category,
    );
  }
  for (const [gender, bands] of Object.entries(WEIGHT_BANDS)) {
    for (const band of bands) {
      const bandCategories = Object.entries(band).map(([code, weight]) => {
        const category = byKey.get(`${code}|${gender}|${weight}`);
        if (!category)
          throw new Error(
            `Giải ${EVENT_ID} không có nội dung ${code} ${gender} ${weight}kg`,
          );
        return category;
      });
      for (const category of bandCategories)
        category.bands.push(bandCategories);
    }
  }
  const uncovered = categories.filter(
    (category) => category.bands.length === 0,
  );
  if (uncovered.length > 0) {
    throw new Error(
      `Nội dung chưa thuộc dải cân nào: ${uncovered.map((category) => category.name).join(', ')}`,
    );
  }
}

// Chọn nội dung cho một VĐV: nội dung ít hồ sơ nhất (cùng giới, đủ điều kiện), rồi có thể thi thêm một loại hình khác
// đúng hạng cân đó. Tăng `counts` cho các nội dung đã chọn.
function planEntries(athlete, categories, counts, eventYear, random) {
  const candidates = categories.filter((category) =>
    isEligible(athlete, category, eventYear),
  );
  if (candidates.length === 0) return [];
  const minCount = Math.min(
    ...candidates.map((category) => counts.get(category.id)),
  );
  const primary = pick(
    random,
    candidates.filter((category) => counts.get(category.id) === minCount),
  );
  const chosen = [primary];
  if (random() < SECOND_ENTRY_RATE) {
    const others = pick(random, primary.bands).filter(
      (category) =>
        category !== primary &&
        candidates.includes(category) &&
        counts.get(category.id) < SECOND_ENTRY_CAP,
    );
    if (others.length > 0) chosen.push(pick(random, others));
  }
  for (const category of chosen)
    counts.set(category.id, counts.get(category.id) + 1);
  return chosen;
}

async function finishEntry(registrationId, outcome) {
  if (outcome === 'approve')
    await api(
      'POST',
      `/competition/admin/registrations/${registrationId}/approve`,
    );
  if (outcome === 'rejected')
    await api(
      'POST',
      `/competition/admin/registrations/${registrationId}/reject`,
    );
}

async function main() {
  const roster = buildRoster();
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
  const eventYear = Number(
    new Intl.DateTimeFormat('en', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
    }).format(new Date(event.start_time)),
  );
  const disciplines = await api('GET', '/competition/admin/disciplines');
  const categories = (
    await api('GET', `/competition/admin/events/${EVENT_ID}/categories`)
  ).filter((category) => category.type === 'INDIVIDUAL' && !category.is_locked);
  attachWeightBands(
    categories,
    new Map(disciplines.map((discipline) => [discipline.id, discipline.code])),
  );

  // Đoàn: đoàn cũ phải có sẵn; đoàn mới chưa có (so tên viết tắt, không phân biệt hoa thường) thì tạo.
  const clubs = await api('GET', '/competition/admin/clubs');
  const clubByShortName = new Map(
    clubs.map((club) => [club.short_name.toUpperCase(), club]),
  );
  const missingOld = EXISTING_CLUB_SHORT_NAMES.filter(
    (shortName) => !clubByShortName.has(shortName),
  );
  if (missingOld.length > 0)
    throw new Error(`Không thấy đoàn cũ: ${missingOld.join(', ')}`);
  for (const club of roster) {
    if (clubByShortName.has(club.short_name)) continue;
    const { name, short_name, city, contact_name, contact_phone, email } = club;
    const created = await api('POST', '/competition/admin/clubs', {
      name,
      short_name,
      city,
      contact_name,
      contact_phone,
      email,
    });
    clubByShortName.set(short_name, created);
    console.log(`+ ${name}`);
  }

  // VĐV của đoàn mới: thiếu CCCD nào thì tạo. Kết quả mong muốn (duyệt, chờ, từ chối) gắn theo CCCD.
  const outcomeByCccd = new Map();
  for (const club of roster) {
    const clubId = clubByShortName.get(club.short_name).id;
    const existingCccds = new Set(
      (await listClubAthletes(clubId)).map((athlete) => athlete.cccd),
    );
    let createdCount = 0;
    for (const { outcome, ...athlete } of club.athletes) {
      outcomeByCccd.set(athlete.cccd, outcome);
      if (existingCccds.has(athlete.cccd)) continue;
      await api('POST', '/competition/admin/athletes', {
        club_id: clubId,
        ...athlete,
        is_active: true,
      });
      createdCount++;
    }
    if (createdCount > 0) console.log(`+ ${createdCount} VĐV ${club.name}`);
  }

  // Đọc VĐV và hồ sơ hiện có của 15 đoàn; đếm hồ sơ theo nội dung để chia đều.
  const clubOrder = [
    ...EXISTING_CLUB_SHORT_NAMES,
    ...roster.map((club) => club.short_name),
  ].map((shortName) => clubByShortName.get(shortName));
  const counts = new Map(categories.map((category) => [category.id, 0]));
  const members = [];
  for (const club of clubOrder) {
    const entriesByAthlete = await listClubEntries(club.id);
    for (const entries of entriesByAthlete.values()) {
      for (const entry of entries)
        if (counts.has(entry.category_id))
          counts.set(entry.category_id, counts.get(entry.category_id) + 1);
    }
    const athletes = (await listClubAthletes(club.id)).sort(
      (left, right) => left.id - right.id,
    );
    for (const athlete of athletes)
      members.push({
        club,
        athlete,
        entries: entriesByAthlete.get(athlete.id) ?? [],
      });
  }

  const random = createSeededRandom(PLAN_SEED);
  let createdEntries = 0;
  let skippedIneligible = 0;
  for (const { club, athlete, entries } of members) {
    const outcome = outcomeByCccd.get(athlete.cccd) ?? 'approve';
    if (entries.length > 0) {
      // VĐV của đoàn mới đã đăng ký mà lần chạy trước dừng giữa chừng: duyệt hoặc từ chối nốt hồ sơ còn chờ.
      if (!outcomeByCccd.has(athlete.cccd)) continue;
      for (const entry of entries.filter((row) => row.status === 'PENDING'))
        await finishEntry(entry.registration_id, outcome);
      continue;
    }
    const chosen = planEntries(athlete, categories, counts, eventYear, random);
    if (chosen.length === 0) {
      skippedIneligible++;
      console.log(
        `- Bỏ qua ${athlete.full_name} (${club.short_name}): không đủ điều kiện nội dung nào`,
      );
      continue;
    }
    for (const category of chosen) {
      const registration = await api(
        'POST',
        `/competition/admin/events/${EVENT_ID}/registrations/individual`,
        {
          category_id: category.id,
          athlete_id: athlete.id,
        },
      );
      await finishEntry(registration.id, outcome);
      createdEntries++;
    }
  }
  console.log(
    `Tạo ${createdEntries} hồ sơ; ${skippedIneligible} VĐV không đủ điều kiện.`,
  );

  // Tổng kết theo đoàn (đếm VĐV theo trạng thái tốt nhất của họ) và theo nội dung.
  const clubRows = [];
  for (const club of clubOrder) {
    const entriesByAthlete = await listClubEntries(club.id);
    const statuses = [...entriesByAthlete.values()].map((entries) =>
      entries.map((entry) => entry.status),
    );
    clubRows.push({
      Đoàn: club.short_name,
      VĐV: (await listClubAthletes(club.id)).length,
      'Đã duyệt': statuses.filter((list) => list.includes('CONFIRMED')).length,
      'Chờ duyệt': statuses.filter(
        (list) => !list.includes('CONFIRMED') && list.includes('PENDING'),
      ).length,
      'Từ chối': statuses.filter((list) =>
        list.every((status) => status === 'DISQUALIFIED'),
      ).length,
      'Hồ sơ': statuses.flat().length,
    });
  }
  console.table(clubRows);
  const registrations = await api(
    'GET',
    `/competition/admin/events/${EVENT_ID}/registrations`,
  );
  console.table(
    categories.map((category) => {
      const rows = registrations.filter(
        (registration) => registration.category.id === category.id,
      );
      const count = (status) =>
        rows.filter((registration) => registration.status === status).length;
      return {
        'Nội dung': category.name,
        'Đã duyệt': count('CONFIRMED'),
        Chờ: count('PENDING'),
        'Từ chối': count('DISQUALIFIED'),
      };
    }),
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
