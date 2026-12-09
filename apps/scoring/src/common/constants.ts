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
