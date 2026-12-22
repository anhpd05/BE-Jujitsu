// Cấu hình cố định của competition ở một chỗ: muốn đổi tên service, giới hạn, độ dài cột thì sửa ở đây.
// Giá trị bí mật hoặc khác nhau theo môi trường (DB, địa chỉ JWKS) không để ở đây mà ở biến môi trường.
import { API_PREFIX } from '@org/guards/auth.model';

export const SERVICE_NAME = 'competition';

// Prefix riêng của service: gateway chuyển nguyên path /api/competition/**, nên không cần bỏ tên service như identity.
export const API_GLOBAL_PREFIX = `${API_PREFIX}/${SERVICE_NAME}`;

// Healthcheck: DB treo thì /health trả 503 sau thời gian này, không treo theo
export const DB_PING_TIMEOUT_MS = 1500;

// Quá thời gian này mà chưa chọn được server Mongo thì báo lỗi, không treo request.
export const MONGO_SERVER_SELECTION_TIMEOUT_MS = 10_000;

// Mã lỗi Postgres khi ghi trùng unique index.
export const POSTGRES_UNIQUE_VIOLATION = '23505';

// Danh sách phân trang của CMS: số dòng mặc định, tối đa mỗi trang, và trang lớn nhất (page quá lớn làm OFFSET vượt
// bigint của Postgres → lỗi 500).
export const LIST_DEFAULT_PAGE_SIZE = 20;
export const LIST_MAX_PAGE_SIZE = 100;
export const LIST_MAX_PAGE = 10_000;

// Độ dài tối đa (ký tự) của các cột chữ; entity và DTO dùng chung để không lệch nhau.
export const NAME_MAX_LENGTH = 255; // tên CLB, VĐV, giải, hạng mục, địa điểm
export const SHORT_TEXT_MAX_LENGTH = 100; // thành phố, người liên hệ, tên loại hình
export const CODE_MAX_LENGTH = 50; // mã loại hình, mã hạng mục
export const CLUB_SHORT_NAME_MAX_LENGTH = 32;
export const DISCIPLINE_SHORT_CODE_MAX_LENGTH = 10;
export const PHONE_MAX_LENGTH = 20;
export const EMAIL_MAX_LENGTH = 254;
export const CCCD_MAX_LENGTH = 20;
export const IMAGE_URL_MAX_LENGTH = 500;
export const LEVEL_MAX_LENGTH = 50; // hạng trọng tài (Quốc gia, Quốc tế...)
export const NATIONALITY_MAX_LENGTH = 50;
export const REFEREE_NOTE_MAX_LENGTH = 255; // ghi chú khi thêm trọng tài vào giải
export const VIDEO_TITLE_MAX_LENGTH = 255;
export const VIDEO_URL_MAX_LENGTH = 500;
export const VIDEO_CATEGORY_MAX_LENGTH = 50;
export const BANNER_TITLE_MAX_LENGTH = 255;
export const BANNER_LINK_MAX_LENGTH = 500;
export const WEIGHT_CLASS_MAX_LENGTH = 10;
export const COLOR_LENGTH = 7; // #RRGGBB

// Màu nhận diện CLB trên CMS; chưa có ô nhập nên DB tự đặt mặc định.
export const DEFAULT_CLUB_COLOR = '#3A3A40';

// Hồ sơ VĐV: năm sinh nhỏ nhất chấp nhận (trước mốc này coi như nhập nhầm).
export const MIN_BIRTH_YEAR = 1900;

// Hạng cân: số, có thể có dấu "+" ở đầu (trên mức cân đó) và phần thập phân, vd "60", "+94", "62.5".
export const WEIGHT_CLASS_PATTERN = /^\+?\d+(\.\d+)?$/;

// Số dòng tối đa một lần tạo hạng mục hàng loạt.
export const BULK_CATEGORY_MAX_ROWS = 100;

// Nhóm tuổi hiển thị trên CMS: khớp đúng (age_min, age_max) thì gọi bằng tên nhóm (null = không giới hạn phía đó).
// Giống bảng PRE của FE (BaseWeb-Jujitsu/src/mocks/competition/engine.ts) để hai bên hiện cùng một nhãn.
export const AGE_GROUPS: readonly {
  label: string;
  ageMin: number | null;
  ageMax: number | null;
}[] = [
  { label: 'U14', ageMin: null, ageMax: 13 },
  { label: 'U16', ageMin: 14, ageMax: 15 },
  { label: 'U18', ageMin: 16, ageMax: 17 },
  { label: 'O18', ageMin: 18, ageMax: null },
];

// Nhãn khi hạng mục không giới hạn tuổi.
export const ALL_AGES_LABEL = 'Mọi lứa';

// Id SERIAL là integer của Postgres: số lớn hơn làm Postgres lỗi 500 nên bị từ chối ngay ở đầu vào.
export const PG_INT_MAX = 2_147_483_647;

// Tuổi lớn nhất nhập được ở giới hạn tuổi của hạng mục; số lớn hơn là nhập nhầm.
export const MAX_CATEGORY_AGE = 120;

// Cấu hình hiệp của loại hình: mặc định khi BTC không nhập, và khoảng nhận được (scoring đợt 4 dùng để chạy đồng hồ).
export const DEFAULT_ROUND_COUNT = 2; // số hiệp mặc định
export const DEFAULT_ROUND_SECONDS = 180; // số giây mỗi hiệp mặc định
export const MIN_ROUND_COUNT = 1; // số hiệp ít nhất
export const MAX_ROUND_COUNT = 5; // số hiệp nhiều nhất
export const MIN_ROUND_SECONDS = 30; // hiệp ngắn nhất (giây)
export const MAX_ROUND_SECONDS = 900; // hiệp dài nhất (giây)

// Độ dài, giới hạn cột của đăng ký, trận, sàn.
export const SLOT_NAME_MAX_LENGTH = 50; // tên sàn
export const REMOVED_REASON_MAX_LENGTH = 255; // lý do BTC gỡ hồ sơ đăng ký
export const ADMIN_ID_MAX_LENGTH = 64; // id admin (IAuthUser.id) lưu ở người gỡ hồ sơ
export const TEAM_MAX_MEMBERS = 20; // số thành viên tối đa của một đội (không tính trưởng đội)
export const FINISH_TIME_MAX_LENGTH = 8; // thời điểm kết thúc trận trong hiệp, dạng M:SS hoặc MM:SS
export const MATCH_DESCRIPTION_MAX_LENGTH = 1000; // mô tả cách thắng
export const OPEN_ID_MAX_LENGTH = 64; // mã lần bắt đầu trận do laptop ở sân tạo (lệnh match.start)
export const MAX_FINISH_ROUND = 20; // hiệp kết thúc lớn nhất nhập được (tính cả hiệp phụ)

// Múi giờ của giải: tính tuổi VĐV theo năm của ngày bắt đầu giải và giờ dự kiến của trận theo giờ Việt Nam.
export const EVENT_TIME_ZONE = 'Asia/Ho_Chi_Minh';
// Lệch giờ VN so với UTC (VN không đổi giờ mùa hè): đổi "YYYY-MM-DDTHH:mm" giờ VN của event PRO sang Date và ngược lại.
export const VN_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

// Nhánh PRO: độ dài cột, giới hạn số, điểm xếp hạng.
export const PRO_SHORT_TEXT_MAX_LENGTH = 50; // mùa giải, hạng cân, đơn vị, biệt danh
export const PRO_MAX_RECORD = 999; // số trận thắng/thua/hòa nhập tay
export const PRO_MAX_RANK = 999; // hạng hiện tại của võ sĩ
export const PRO_MAX_POINTS = 1_000_000; // điểm một dòng bảng xếp hạng
export const PRO_RANK_POINTS_WIN = 40; // điểm cộng cho mỗi trận thắng trên thẻ đấu
export const PRO_RANK_POINTS_SUBMISSION_BONUS = 20; // cộng thêm khi thắng khóa siết
// Bảng luật điểm hiển thị ở CMS (nhãn, điểm); hai dòng cuối là luật "Tính lại điểm" thật sự dùng.
export const PRO_POINT_RULES: readonly (readonly [string, string])[] = [
  ['Vô địch', '400'],
  ['Á quân', '280'],
  ['Hạng 3', '180'],
  ['Thắng mỗi trận', String(PRO_RANK_POINTS_WIN)],
  ['Thắng khóa siết', `+${PRO_RANK_POINTS_SUBMISSION_BONUS}`],
];
export const PRO_POINT_FACTOR_NOTE =
  'Hệ số giải: Quốc gia ×1,0 · Khu vực ×0,6 · Phong trào ×0,3';

// Luật bốc thăm sơ đồ: chỉ cảnh báo, không chặn.
export const BRACKET_MIN_CLUBS = 3; // hạng mục nên có ít nhất từng này CLB
export const BRACKET_MAX_PER_CLUB = 3; // mỗi CLB nên có nhiều nhất từng này VĐV trong một hạng mục

// Số người tối đa của một lần bốc thăm hoặc xếp tay sơ đồ: bốc KO 256 người cỡ CLB ≤ 4 mất khoảng 10–40 ms, ca xấu
// (nhiều CLB cỡ lẻ khác nhau) tới hàng chục giây; vượt mức thì 400 TOO_MANY_ENTRIES.
export const BRACKET_MAX_ENTRIES = 256;

// Giới hạn bảng xếp sàn BTC gửi lên (cận dưới viết thẳng trong DTO).
export const MAX_COMPETITION_DAYS = 30; // số ngày thi đấu của một giải
export const MAX_MATCH_MINUTES = 120; // phút dự kiến mỗi trận trên sàn
export const MAX_REST_MINUTES = 120; // phút nghỉ giữa hai trận trên sàn
export const MAX_DELAY_MINUTES = 600; // phút trễ cộng thêm vào giờ bắt đầu sàn
export const MAX_MATCHES_PER_SLOT = 500; // số trận tối đa trong hàng chờ một sàn
export const MAX_SLOT_DISPLAY_ORDER = 100; // thứ tự hiển thị lớn nhất của sàn
export const MAX_SLOTS_PER_EVENT = 300; // số sàn của mọi ngày trong một bảng xếp sàn

// Link video hợp lệ: YouTube dạng youtube.com/watch?v=... hoặc youtu.be/...; giống isYoutubeUrl của FE.
// Link khi bấm banner: link https ngoài, hoặc đường dẫn trong app/web mà app đổi được sang màn tương ứng
// (/giai/:id, /vdv/:id, /cua-hang, /video).
export const BANNER_LINK_PATTERN =
  /^(?:https:\/\/[^\s]+|\/(?:giai|vdv)\/\d+|\/cua-hang|\/video)$/;
export const YOUTUBE_URL_PATTERN =
  /^https:\/\/(www\.)?youtube\.com\/watch\?v=[\w-]+|^https:\/\/youtu\.be\/[\w-]+/;

// Gọi YouTube oEmbed lấy tên video: quá thời gian này thì báo lỗi, không treo request.
export const YOUTUBE_OEMBED_TIMEOUT_MS = 5000;
export const YOUTUBE_OEMBED_URL = 'https://www.youtube.com/oembed';

// RabbitMQ (E1): xử lý từng tin một theo thứ tự gửi (trận vòng sau không chạy trước trận vòng trước).
export const RMQ_PREFETCH_COUNT = 1;
// Nest chỉ nghe lần nối lỗi đầu tiên: số lớn hơn 1 làm app treo khi broker chết. 1 = nối hỏng thì app dừng kèm lỗi.
export const RMQ_MAX_CONNECTION_ATTEMPTS = 1;

// Thông báo của giải: độ dài tiêu đề, nội dung; số ký tự nội dung đưa vào thông báo đẩy (màn khóa điện thoại cắt bớt).
export const ANNOUNCEMENT_TITLE_MAX_LENGTH = 200;
export const ANNOUNCEMENT_BODY_MAX_LENGTH = 5000;
export const PUSH_BODY_MAX_LENGTH = 180;

// Topic FCM của một giải: app gọi subscribeToTopic(`event_<id>`) khi fan theo dõi giải đó.
export const eventPushTopic = (eventId: number) => `event_${eventId}`;

// Cân võ sĩ: số cân tối đa (khớp numeric(5,2)), số dòng cân một lần lưu, giờ cân HH:MM.
export const WEIGH_KG_MAX = 999.99;
export const WEIGH_ENTRIES_MAX = 500;
export const WEIGH_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const WEIGH_WALKOVER_DESCRIPTION = 'Thắng do đối thủ rớt cân';

// Ảnh đẩy lên Cloudinary: FE xin chữ ký ở BE rồi tải thẳng lên Cloudinary (BE không giữ file). Mỗi loại ảnh một thư mục
// riêng để dọn và phân quyền xem sau này; thêm loại mới thì thêm cả ở đây lẫn FE (src/api/competition/uploads.ts).
export const UPLOAD_KINDS = [
  'event_poster',
  'announcement',
  'athlete_avatar',
  'athlete_cccd',
  'product',
  'pro_event_poster',
  'pro_fighter_photo',
  'banner',
] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];
export const UPLOAD_FOLDERS: Record<UploadKind, string> = {
  event_poster: 'vimma/events',
  announcement: 'vimma/announcements',
  athlete_avatar: 'vimma/athletes/avatar',
  athlete_cccd: 'vimma/athletes/cccd',
  product: 'vimma/products',
  pro_event_poster: 'vimma/pro/events',
  pro_fighter_photo: 'vimma/pro/fighters',
  banner: 'vimma/banners',
};
// Cloudinary tự từ chối file ngoài các đuôi này (tham số được ký nên FE không đổi được); dung lượng tối đa chỉ để FE báo sớm.
export const UPLOAD_ALLOWED_FORMATS = 'jpg,jpeg,png,webp';
export const UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
// Ảnh CCCD tải lên dạng riêng tư (type=authenticated): link trần không mở được, CMS xem qua link tải có chữ ký, hết hạn
// sau chừng này giây (đủ để mở form và xem; tải lại màn là có link mới).
export const CCCD_UPLOAD_TYPE = 'authenticated';
export const CCCD_VIEW_URL_TTL_SECONDS = 10 * 60;
// Trang chủ app (GET /public/home): số dòng mỗi phần và thời gian giữ feed trong process.
export const HOME_RECAP_STANDINGS_LIMIT = 3; // số CLB đầu bảng tổng sắp ở card tổng kết giải
export const HOME_FEATURED_VIDEO_LIMIT = 3; // số video nổi bật
export const HOME_NEWS_LIMIT = 3; // số tin mới nhất
export const HOME_FEED_CACHE_TTL_MS = 60_000; // feed giống nhau cho mọi người, giữ 60 giây
