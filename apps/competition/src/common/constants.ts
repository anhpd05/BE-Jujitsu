// Cấu hình cố định của competition ở một chỗ: muốn đổi tên service, giới hạn, độ dài cột thì sửa ở đây.
// Giá trị bí mật hoặc khác nhau theo môi trường (DB, địa chỉ JWKS) không để ở đây mà ở biến môi trường.
import { API_PREFIX } from '@org/guards/auth.model';

export const SERVICE_NAME = 'competition';

// Prefix riêng của service: gateway chuyển nguyên path /api/competition/**, nên không cần bỏ tên service như identity.
export const API_GLOBAL_PREFIX = `${API_PREFIX}/${SERVICE_NAME}`;

// Healthcheck: DB treo thì /health trả 503 sau thời gian này, không treo theo
export const DB_PING_TIMEOUT_MS = 1500;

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

// Thông báo của giải: độ dài tiêu đề, nội dung; số ký tự nội dung đưa vào thông báo đẩy (màn khóa điện thoại cắt bớt).
export const ANNOUNCEMENT_TITLE_MAX_LENGTH = 200;
export const ANNOUNCEMENT_BODY_MAX_LENGTH = 5000;
export const PUSH_BODY_MAX_LENGTH = 180;

// Topic FCM của một giải: app gọi subscribeToTopic(`event_<id>`) khi fan theo dõi giải đó.
export const eventPushTopic = (eventId: number) => `event_${eventId}`;

// Mongo: quá thời gian này chưa chọn được server thì lệnh báo lỗi thay vì treo.
export const MONGO_SERVER_SELECTION_TIMEOUT_MS = 10_000;
