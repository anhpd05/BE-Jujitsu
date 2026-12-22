// Cấu hình cố định của commerce ở một chỗ: muốn đổi tên service, giới hạn, độ dài cột, thời gian giữ hàng thì sửa ở đây.
// Giá trị bí mật hoặc khác nhau theo môi trường (DB, khóa SePay) không để ở đây mà ở biến môi trường.
import { API_PREFIX } from '@org/guards/auth.model';

export const SERVICE_NAME = 'commerce';

// Prefix riêng của service: gateway chuyển nguyên path /api/commerce/**.
export const API_GLOBAL_PREFIX = `${API_PREFIX}/${SERVICE_NAME}`;

// Healthcheck: DB treo thì /health trả 503 sau thời gian này, không treo theo
export const DB_PING_TIMEOUT_MS = 1500;

// Mã lỗi Postgres khi ghi trùng unique index.
export const POSTGRES_UNIQUE_VIOLATION = '23505';

// Danh sách phân trang của CMS: số dòng mặc định, tối đa mỗi trang, trang lớn nhất (OFFSET quá lớn làm Postgres lỗi).
export const LIST_DEFAULT_PAGE_SIZE = 20;
export const LIST_MAX_PAGE_SIZE = 100;
export const LIST_MAX_PAGE = 10_000;

// Id SERIAL là integer của Postgres: số lớn hơn làm Postgres lỗi 500 nên bị từ chối ngay ở đầu vào.
export const PG_INT_MAX = 2_147_483_647;

// Độ dài tối đa (ký tự) của các cột chữ; entity và DTO dùng chung để không lệch nhau.
export const NAME_MAX_LENGTH = 255; // tên sản phẩm, người nhận
export const VARIANT_NAME_MAX_LENGTH = 100; // tên biến thể (S, M, L, Đỏ…)
export const OPTION_LABEL_MAX_LENGTH = 50; // nhãn nhóm biến thể ("Size", "Màu")
export const IMAGE_URL_MAX_LENGTH = 500;
export const PHONE_MAX_LENGTH = 20;
export const ADDRESS_MAX_LENGTH = 500;
export const NOTE_MAX_LENGTH = 500; // lý do hủy, ghi chú hoàn tiền, ghi chú giao hàng
export const ORDER_CODE_LENGTH = 16; // DH + yymmdd + 8 ký tự

// Số ảnh tối đa trong thư viện ảnh của một sản phẩm và số dòng thông số kỹ thuật.
export const PRODUCT_MAX_IMAGES = 10;
export const PRODUCT_MAX_SPECS = 30;
// Số biến thể tối đa tạo cùng lúc với sản phẩm.
export const PRODUCT_MAX_VARIANTS = 50;
// Giá tối đa một biến thể (VND): chặn nhập nhầm số quá lớn làm tổng đơn tràn cột.
export const PRICE_MAX_VND = 1_000_000_000;

// Giỏ hàng (Redis): số lượng tối đa của một món, số món khác nhau tối đa, thời gian giữ giỏ không ai đụng tới.
export const CART_MAX_QUANTITY_PER_ITEM = 99;
export const CART_MAX_ITEMS = 50;
export const CART_TTL_SECONDS = 30 * 24 * 60 * 60;
// Khóa Redis của giỏ một fan: hash { id biến thể → số lượng }. Tên khóa đặt ở đây, không rải trong code.
export const cartRedisKey = (userId: string) => `commerce:cart:${userId}`;

// Đơn hàng: phí giao hàng (hiện miễn phí, chưa tính theo vùng), thời gian giữ hàng chờ thanh toán. Đơn vẫn ghi
// shipping_fee nên muốn thu phí lại chỉ cần đổi số ở đây.
export const SHIPPING_FEE_VND = 0;
export const ORDER_PAYMENT_WINDOW_MINUTES = 15;
// Mã đơn: tiền tố + yymmdd + phần ngẫu nhiên (chữ hoa và số, bỏ ký tự dễ nhầm 0/O, 1/I).
export const ORDER_CODE_PREFIX = 'DH';
export const ORDER_CODE_RANDOM_LENGTH = 8;
export const ORDER_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// Quá hạn chừng này phút mà vẫn không hỏi được SePay (SePay lỗi, khóa sai) thì vẫn hủy để trả hàng về kho; tiền về
// muộn sau đó thì đơn tự sang chờ hoàn tiền.
export const ORDER_EXPIRY_LOOKUP_GRACE_MINUTES = 30;
// Mỗi lượt job hết hạn xử lý tối đa chừng này đơn, phần còn lại để lượt sau.
export const ORDER_EXPIRY_BATCH_SIZE = 50;

// Vé: mã đơn vé cùng dạng mã đơn hàng nhưng tiền tố VE (IPN dựa vào tiền tố để biết loại đơn); phí dịch vụ mỗi vé.
export const TICKET_ORDER_CODE_PREFIX = 'VE';
export const TICKET_SERVICE_FEE_VND = 5_000;
// Số vé tối đa một đơn: khu có số ghế và khu ghế tự do.
export const TICKET_MAX_SEATED_PER_ORDER = 4;
export const TICKET_MAX_GENERAL_PER_ORDER = 6;
// Khu có số ghế: mỗi hàng 8 ghế (sơ đồ trên app vẽ 4 ghế mỗi bên lối đi), hàng đặt tên A, B, C…
export const TICKET_SEATS_PER_ROW = 8;
export const TICKET_MAX_SEAT_ROWS = 10;
export const TICKET_ZONE_MAX_CAPACITY = 10_000;
// Mã vé in trong QR: VJ- + phần ngẫu nhiên đủ dài để không đoán được (32^16).
export const TICKET_CODE_PREFIX = 'VJ-';
export const TICKET_CODE_RANDOM_LENGTH = 16;
export const TICKET_CODE_LENGTH = 32;
export const TICKET_SHORT_TEXT_MAX_LENGTH = 50; // tên ngắn của buổi, tên khu, cổng

// SePay: đơn vị tiền tệ, nội dung đơn hiện trên trang thanh toán, thời gian chờ khi gọi API tra đơn.
export const SEPAY_CURRENCY = 'VND';
export const SEPAY_REQUEST_TIMEOUT_MS = 5_000;
