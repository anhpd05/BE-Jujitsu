import { API_PREFIX } from '@org/guards/auth.model';

// FE cũng chờ tối đa 10 giây (REQUEST_TIMEOUT_MS ở BaseWeb-Jujitsu), nên gateway cắt cùng mốc.
export const PROXY_TIMEOUT_MS = 10_000;

// Trình duyệt nhớ kết quả preflight CORS 10 phút, đỡ một request OPTIONS trước mỗi lần gọi API.
export const CORS_PREFLIGHT_MAX_AGE_SECONDS = 10 * 60;

// Docker/Coolify gọi path này 15 giây/lần để biết gateway còn sống; không ghi log.
export const HEALTH_PATH = `/${API_PREFIX}/health`;

// Tên ghi vào trường `service` của thân lỗi và vào log khi chính gateway trả lời.
export const GATEWAY_SERVICE_NAME = 'gateway';
