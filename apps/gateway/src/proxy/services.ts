// Bảng service đứng sau gateway: request /api/<name>/** được chuyển tới service đó.
// devUrl dùng khi chạy nx serve trên máy dev; trên VPS docker-compose.apps.yml truyền URL theo tên service.
export interface ServiceRoute {
  name: string;
  urlEnv: string;
  devUrl: string;
  // identity còn đặt prefix "api" (chưa phải "api/identity") nên gateway phải bỏ "/identity" khỏi path.
  // Xóa cờ này khi identity đổi sang prefix "api/identity" như competition, commerce.
  stripName?: boolean;
}

export const SERVICE_ROUTES: readonly ServiceRoute[] = [
  {
    name: 'identity',
    urlEnv: 'IDENTITY_URL',
    devUrl: 'http://localhost:3001',
    stripName: true,
  },
  {
    name: 'competition',
    urlEnv: 'COMPETITION_URL',
    devUrl: 'http://localhost:3002',
  },
  {
    name: 'commerce',
    urlEnv: 'COMMERCE_URL',
    devUrl: 'http://localhost:3004',
  },
];

// So theo cả đoạn path: /api/identity/x thuộc identity, /api/identityx thì không.
export function belongsTo(route: ServiceRoute, path: string): boolean {
  const base = `/api/${route.name}`;
  return (
    path === base || path.startsWith(`${base}/`) || path.startsWith(`${base}?`)
  );
}

// Path service nhận được. Giữ nguyên path, trừ service còn cờ stripName.
export function upstreamPath(route: ServiceRoute, path: string): string {
  return route.stripName
    ? `/api${path.slice(`/api/${route.name}`.length)}`
    : path;
}
