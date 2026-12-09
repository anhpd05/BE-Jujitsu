// Một trang kết quả của danh sách phân trang: items của trang, tổng số dòng khớp bộ lọc, trang và số dòng mỗi trang.
export interface IPage<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}
