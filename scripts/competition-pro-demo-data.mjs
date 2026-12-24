// Nạp dữ liệu demo nhánh PRO như BTC thao tác trên CMS, chỉ qua API admin: 2 hệ thống giải, 24 võ sĩ PRO (4 hạng cân),
// 6 event PRO (3 đã kết thúc, 1 đang diễn ra, 2 sắp tới) kèm thẻ đấu và kết quả, 4 bảng xếp hạng đã tính điểm và công khai.
//   npx nx run-many -t serve -p identity gateway competition   (cửa sổ khác; DB là DB chung trên VPS)
//   node scripts/competition-pro-demo-data.mjs
// Chạy lại không tạo trùng: giải theo tên, võ sĩ theo họ tên, event theo tên (event đã có thì bỏ qua thẻ đấu), bảng xếp
// hạng theo mã, dòng bảng theo võ sĩ. Tài khoản admin lấy từ SEED_SUPER_ADMIN_* trong apps/identity/.env, không in ra.
import { readFileSync } from 'node:fs';

const API_URL = process.env.API_URL ?? 'http://localhost:3100/api';
const ENV_FILE = process.env.ENV_FILE ?? 'apps/identity/.env';

const LEAGUES = [
  {
    name: 'VJF Pro League',
    kind: 'PRO_EVENT',
    season: 'Mùa 2026',
    is_active: true,
  },
  {
    name: 'Road to VJF Pro',
    kind: 'PRO_ROAD',
    season: 'Mùa 2026',
    is_active: true,
  },
];

// Mỗi hạng cân một bảng xếp hạng; `points` là điểm trước khi có hệ thống của võ sĩ theo thứ tự trong `fighters`.
// Võ sĩ: [họ tên, biệt danh, đơn vị, thắng, thua, hòa].
const DIVISIONS = [
  {
    division: '62kg',
    code: 'NWM62',
    label: 'Ne-Waza Nam 62kg',
    points: [320, 270, 220, 180, 130, 90],
    fighters: [
      ['Nguyễn Văn Hùng', 'Mãng Xà', 'HN', 14, 2, 1],
      ['Trần Minh Khoa', null, 'HCM', 11, 4, 0],
      ['Lê Quốc Bảo', 'Bảo Thép', 'DN', 9, 3, 1],
      ['Phạm Đức Anh', null, 'HP', 8, 5, 0],
      ['Võ Thành Đạt', null, 'CT', 6, 4, 2],
      ['Đỗ Hoàng Long', 'Rồng Con', 'QDO', 5, 3, 0],
    ],
  },
  {
    division: '69kg',
    code: 'NWM69',
    label: 'Ne-Waza Nam 69kg',
    points: [360, 300, 240, 190, 150, 100],
    fighters: [
      ['Trần Văn Nam', 'The Python', 'HCM', 16, 1, 0],
      ['Bùi Tiến Dũng', null, 'HN', 12, 3, 1],
      ['Hoàng Gia Huy', 'Hổ Xám', 'CAN', 10, 4, 0],
      ['Ngô Thanh Tùng', null, 'NA', 8, 4, 1],
      ['Đặng Quang Vinh', null, 'DN', 7, 5, 0],
      ['Lý Minh Trí', null, 'AG', 4, 3, 1],
    ],
  },
  {
    division: '77kg',
    code: 'NWM77',
    label: 'Ne-Waza Nam 77kg',
    points: [340, 280, 230, 170, 120, 70],
    fighters: [
      ['Phan Văn Sơn', 'Gấu Núi', 'QDO', 15, 2, 0],
      ['Nguyễn Hữu Thắng', null, 'HN', 11, 3, 0],
      ['Vũ Đình Phong', 'Cuồng Phong', 'HP', 9, 4, 1],
      ['Huỳnh Tấn Lộc', null, 'HCM', 7, 4, 0],
      ['Mai Xuân Trường', null, 'KH', 6, 6, 1],
      ['Cao Văn Hiếu', null, 'QN', 3, 2, 0],
    ],
  },
  {
    division: 'Nữ 52kg',
    code: 'NWF52',
    label: 'Ne-Waza Nữ 52kg',
    points: [300, 250, 200, 160, 110, 60],
    fighters: [
      ['Nguyễn Thị Lan', 'Sóc Nhỏ', 'HN', 13, 2, 0],
      ['Trần Thu Hà', null, 'HCM', 10, 3, 1],
      ['Lê Ngọc Ánh', 'Ánh Kim', 'DN', 9, 4, 0],
      ['Phạm Thị Hương', null, 'CAN', 7, 3, 0],
      ['Đoàn Mỹ Linh', null, 'CT', 5, 4, 1],
      ['Hà Bảo Trân', null, 'AG', 3, 2, 0],
    ],
  },
];

// Event PRO; thẻ đấu theo thứ tự, trận cuối là main event. Trận: [góc đỏ, góc xanh, góc thắng, hình thức] hoặc chỉ hai
// võ sĩ khi chưa đấu. Event ENDED được tạo ở UPCOMING để thêm trận, ghi kết quả rồi mới chuyển trạng thái.
const EVENTS = [
  {
    name: 'VJF Fight Night 01',
    league: 'VJF Pro League',
    start: '2026-10-18T19:00',
    venue: 'NTĐ Quần Ngựa, Hà Nội',
    status: 'ENDED',
    bouts: [
      ['Phạm Đức Anh', 'Võ Thành Đạt', 'RED', 'DECISION'],
      ['Lê Ngọc Ánh', 'Phạm Thị Hương', 'BLUE', 'SUBMISSION'],
      ['Vũ Đình Phong', 'Mai Xuân Trường', 'RED', 'TKO'],
      ['Trần Văn Nam', 'Bùi Tiến Dũng', 'RED', 'SUBMISSION'],
    ],
  },
  {
    name: 'VJF Fight Night 02',
    league: 'VJF Pro League',
    start: '2026-11-22T19:00',
    venue: 'NTĐ Phú Thọ, TP.HCM',
    status: 'ENDED',
    bouts: [
      ['Ngô Thanh Tùng', 'Lý Minh Trí', 'DRAW', 'DRAW'],
      ['Trần Minh Khoa', 'Đỗ Hoàng Long', 'BLUE', 'DECISION'],
      ['Trần Thu Hà', 'Đoàn Mỹ Linh', 'RED', 'SUBMISSION'],
      ['Nguyễn Hữu Thắng', 'Huỳnh Tấn Lộc', 'RED', 'KO'],
      ['Nguyễn Văn Hùng', 'Lê Quốc Bảo', 'RED', 'SUBMISSION'],
    ],
  },
  {
    name: 'Road to VJF Pro: Đà Nẵng',
    league: 'Road to VJF Pro',
    start: '2026-12-06T18:30',
    venue: 'Cung Thể thao Tiên Sơn, Đà Nẵng',
    status: 'ENDED',
    bouts: [
      ['Đặng Quang Vinh', 'Lý Minh Trí', 'RED', 'DECISION'],
      ['Cao Văn Hiếu', 'Mai Xuân Trường', 'BLUE', 'SUBMISSION'],
      ['Lê Ngọc Ánh', 'Hà Bảo Trân', 'RED', 'SUBMISSION'],
    ],
  },
  {
    name: 'VJF Fight Night Giáng sinh',
    league: 'VJF Pro League',
    start: '2026-12-22T19:00',
    venue: 'Cung Thể thao Trịnh Hoài Đức, Hà Nội',
    status: 'LIVE',
    bouts: [
      ['Phạm Đức Anh', 'Lê Quốc Bảo', 'BLUE', 'DECISION'],
      ['Vũ Đình Phong', 'Cao Văn Hiếu', 'RED', 'SUBMISSION'],
      ['Phạm Thị Hương', 'Đoàn Mỹ Linh'],
      ['Hoàng Gia Huy', 'Bùi Tiến Dũng'],
    ],
  },
  {
    name: 'VJF Fight Night 03',
    league: 'VJF Pro League',
    start: '2027-01-17T19:00',
    venue: 'NTĐ Quần Ngựa, Hà Nội',
    status: 'UPCOMING',
    bouts: [
      ['Võ Thành Đạt', 'Đỗ Hoàng Long'],
      ['Ngô Thanh Tùng', 'Đặng Quang Vinh'],
      ['Trần Thu Hà', 'Lê Ngọc Ánh'],
      ['Huỳnh Tấn Lộc', 'Mai Xuân Trường'],
      ['Trần Văn Nam', 'Hoàng Gia Huy'],
    ],
  },
  {
    name: 'Road to VJF Pro: Cần Thơ',
    league: 'Road to VJF Pro',
    start: '2027-02-21T18:30',
    venue: 'NTĐ TP. Cần Thơ',
    status: 'UPCOMING',
    bouts: [
      ['Trần Minh Khoa', 'Võ Thành Đạt'],
      ['Hà Bảo Trân', 'Đoàn Mỹ Linh'],
      ['Phan Văn Sơn', 'Nguyễn Hữu Thắng'],
    ],
  },
];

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

const PRO = '/competition/admin/pro';

async function seedLeagues() {
  const existing = await api('GET', `${PRO}/leagues`);
  const ids = new Map(existing.map((league) => [league.name, league.id]));
  for (const league of LEAGUES) {
    if (ids.has(league.name)) continue;
    ids.set(league.name, (await api('POST', `${PRO}/leagues`, league)).id);
    console.log(`+ giải ${league.name}`);
  }
  return ids;
}

async function seedFighters() {
  const existing = await api('GET', `${PRO}/fighters`);
  const ids = new Map(
    existing.map((fighter) => [fighter.full_name, fighter.id]),
  );
  for (const { division, fighters } of DIVISIONS) {
    for (const [
      index,
      [fullName, nickname, unit, win, loss, draw],
    ] of fighters.entries()) {
      if (ids.has(fullName)) continue;
      const { id } = await api('POST', `${PRO}/fighters`, {
        full_name: fullName,
        nickname,
        division,
        unit,
        corner: index % 2 === 0 ? 'RED' : 'BLUE',
        rank: index + 1,
        win,
        loss,
        draw,
        is_active: true,
      });
      ids.set(fullName, id);
      console.log(`+ võ sĩ ${fullName} (${division})`);
    }
  }
  return ids;
}

async function seedEvents(leagueIds, fighterIds) {
  const existing = new Set(
    (await api('GET', `${PRO}/events`)).map((event) => event.name),
  );
  for (const event of EVENTS) {
    if (existing.has(event.name)) continue;
    const body = {
      name: event.name,
      league_id: leagueIds.get(event.league),
      start: event.start,
      venue: event.venue,
      status: event.status === 'ENDED' ? 'UPCOMING' : event.status,
    };
    const { id } = await api('POST', `${PRO}/events`, body);
    for (const [index, [red, blue]] of event.bouts.entries()) {
      await api('POST', `${PRO}/events/${id}/bouts`, {
        red_fighter_id: fighterIds.get(red),
        blue_fighter_id: fighterIds.get(blue),
        main_event: index === event.bouts.length - 1,
      });
    }
    const card = (await api('GET', `${PRO}/events`)).find(
      (e) => e.id === id,
    ).bouts;
    for (const [red, blue, winner, method] of event.bouts) {
      if (!winner) continue;
      const bout = card.find(
        (b) =>
          b.red_fighter_id === fighterIds.get(red) &&
          b.blue_fighter_id === fighterIds.get(blue),
      );
      await api('PUT', `${PRO}/events/${id}/bouts/${bout.id}/result`, {
        winner,
        method,
      });
    }
    if (event.status !== body.status) {
      await api('PATCH', `${PRO}/events/${id}`, {
        ...body,
        status: event.status,
      });
    }
    console.log(
      `+ event ${event.name} (${event.status}, ${event.bouts.length} trận)`,
    );
  }
}

async function seedRankings(fighterIds) {
  let tables = await api('GET', `${PRO}/rankings`);
  for (const { code, label, fighters, points } of DIVISIONS) {
    let table = tables.find((t) => t.code === code);
    if (!table) {
      await api('POST', `${PRO}/rankings`, { code, label });
      tables = await api('GET', `${PRO}/rankings`);
      table = tables.find((t) => t.code === code);
      console.log(`+ bảng xếp hạng ${code}`);
    }
    const present = new Set(table.rows.map((row) => row.fighter_id));
    const added = [];
    for (const [index, [fullName]] of fighters.entries()) {
      const fighterId = fighterIds.get(fullName);
      if (present.has(fighterId)) continue;
      await api('POST', `${PRO}/rankings/${table.id}/rows`, {
        fighter_id: fighterId,
      });
      added.push([fighterId, points[index]]);
    }
    if (added.length > 0) {
      const rows = (await api('GET', `${PRO}/rankings`)).find(
        (t) => t.id === table.id,
      ).rows;
      for (const [fighterId, value] of added) {
        const row = rows.find((r) => r.fighter_id === fighterId);
        await api('PATCH', `${PRO}/rankings/${table.id}/rows/${row.id}`, {
          points: value,
        });
      }
    }
    const { counted } = await api(
      'POST',
      `${PRO}/rankings/${table.id}/recalculate`,
    );
    if (!table.published_at) {
      await api('POST', `${PRO}/rankings/${table.id}/publish`, {
        published: true,
      });
    }
    console.log(
      `= bảng ${code}: +${added.length} dòng, tính ${counted} trận, đã công khai`,
    );
  }
}

async function main() {
  const login = await api('POST', '/identity/admin/auth/login', {
    email: readEnvValue('SEED_SUPER_ADMIN_EMAIL'),
    password: readEnvValue('SEED_SUPER_ADMIN_PASSWORD'),
  });
  accessToken = login.access_token;

  const leagueIds = await seedLeagues();
  const fighterIds = await seedFighters();
  await seedEvents(leagueIds, fighterIds);
  await seedRankings(fighterIds);
  console.log('Xong.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
