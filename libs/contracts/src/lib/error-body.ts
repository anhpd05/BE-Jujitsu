// Thân lỗi JSON trả cho FE khi chính gateway (hoặc service sau này) tự trả lỗi, ví dụ:
// { statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: '...', requestId: '9f1c…', service: 'gateway' }.
// FE đọc `code` để rẽ nhánh, `requestId` để báo lỗi (tìm đúng dòng log), `service` để biết lỗi dừng ở đâu.
export interface IErrorBody {
  statusCode: number;
  code: string;
  message: string;
  requestId: string;
  service: string;
}
