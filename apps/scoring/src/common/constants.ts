// Cấu hình cố định của scoring ở một chỗ: muốn đổi tên service, thời gian chờ, giới hạn thì sửa ở đây.
// Giá trị bí mật hoặc khác nhau theo môi trường (Mongo, RabbitMQ, khóa sân) không để ở đây mà ở biến môi trường.
import { API_PREFIX } from '@org/guards/auth.model';

export const SERVICE_NAME = 'scoring';

// Prefix riêng của service: gateway chuyển nguyên path /api/scoring/**, nên prefix của service là api/scoring.
export const API_GLOBAL_PREFIX = `${API_PREFIX}/${SERVICE_NAME}`;

// Healthcheck: Mongo treo thì /health trả 503 sau thời gian này, không treo theo.
export const DB_PING_TIMEOUT_MS = 1500;

// Quá thời gian này mà chưa chọn được server Mongo thì báo lỗi, không treo request.
export const MONGO_SERVER_SELECTION_TIMEOUT_MS = 10_000;

// Khóa API của laptop sân (header x-venue-key): độ dài tối thiểu để khó đoán.
export const VENUE_KEY_MIN_LENGTH = 32;

// Giới hạn dữ liệu sân gửi lên (DTO và schema dùng chung).
export const OPEN_ID_MAX_LENGTH = 64; // mã lần mở trận do laptop sân sinh, giống competition
export const PG_INT_MAX = 2_147_483_647; // id trận, id giải là SERIAL của competition
export const MAX_ROUND = 20; // hiệp lớn nhất (tính cả hiệp phụ), giống MAX_FINISH_ROUND của competition
export const MAX_JUDGES_PER_ROUND = 5; // số ghế giám định tối đa một hiệp
export const MAX_SCORE_FIELD = 999; // trần một trường điểm thô, chặn số vô lý
export const MAX_WARNINGS = 3; // cảnh cáo tối đa mỗi góc (luật TTTTC)
export const NAME_MAX_LENGTH = 255; // tên VĐV, CLB, hạng mục, giám định
export const ROUND_LABEL_MAX_LENGTH = 100; // tên vòng ("Tứ kết", "Bảng A - lượt 2")
export const MATCH_DESCRIPTION_MAX_LENGTH = 1000; // mô tả cách thắng, giống competition
