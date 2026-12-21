// Mỗi request ghi HAI dòng JSON qua console.log (k6 chạy với --console-output):
//   {"ev":"sent", ...}  ngay trước khi gửi
//   {"ev":"done", ...}  khi có kết quả
// Request treo mãi (không bao giờ có dòng "done") vẫn đếm được nhờ dòng "sent".
// Không dùng http_req_duration của k6: số này không tính DNS và thời gian nối. Giờ lấy bằng Date.now() ở cả hai đầu.

export function logSent(id, path, mode, ts) {
  console.log(JSON.stringify({ ev: 'sent', id, path, mode, ts }));
}

// Đọc mã lỗi từ thân JSON khi server trả 4xx/5xx; 2xx không parse cho nhẹ.
function readErrorBody(res) {
  if (res.status < 400) return {};
  try {
    const body = JSON.parse(res.body);
    return { code: body.code, rid: body.requestId, svc: body.service };
  } catch (_) {
    return {};
  }
}

export function logDone(id, path, mode, ts, res) {
  const rec = {
    ev: 'done',
    id,
    path,
    mode,
    ts,
    td: Date.now(),
    status: res.status,
  };
  if (res.status === 0) {
    rec.errCode = res.error_code;
    rec.err = res.error;
  } else {
    Object.assign(rec, readErrorBody(res));
  }
  console.log(JSON.stringify(rec));
}
