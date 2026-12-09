import { isServicePath, SERVICE_ROUTES, toUpstreamPath } from './services';

// Lấy route theo tên trong bảng thật; thiếu thì test báo lỗi rõ ràng thay vì undefined.
const findServiceRoute = (name: string) => {
  const found = SERVICE_ROUTES.find((r) => r.name === name);
  if (!found) throw new Error(`thiếu route ${name}`);
  return found;
};

describe('isServicePath', () => {
  it('nhận path của đúng service, kể cả khi có query', () => {
    expect(
      isServicePath(findServiceRoute('competition'), '/api/competition'),
    ).toBe(true);
    expect(
      isServicePath(
        findServiceRoute('competition'),
        '/api/competition/samples',
      ),
    ).toBe(true);
    expect(
      isServicePath(findServiceRoute('competition'), '/api/competition?x=1'),
    ).toBe(true);
  });

  it('nhận path kênh V của scoring', () => {
    expect(
      isServicePath(
        findServiceRoute('scoring'),
        '/api/scoring/venue/day-package',
      ),
    ).toBe(true);
  });

  it('không nhận tên service dài hơn hay path của gateway', () => {
    expect(
      isServicePath(findServiceRoute('identity'), '/api/identityx/auth'),
    ).toBe(false);
    expect(isServicePath(findServiceRoute('identity'), '/api/docs')).toBe(
      false,
    );
  });
});

describe('toUpstreamPath', () => {
  it('giữ nguyên path cho service đã có prefix api/<tên>', () => {
    expect(
      toUpstreamPath(findServiceRoute('commerce'), '/api/commerce/docs-json'),
    ).toBe('/api/commerce/docs-json');
  });

  it('giữ nguyên path của scoring (prefix api/scoring)', () => {
    expect(
      toUpstreamPath(findServiceRoute('scoring'), '/api/scoring/health'),
    ).toBe('/api/scoring/health');
  });

  it('bỏ /identity khi identity còn prefix api', () => {
    expect(
      toUpstreamPath(findServiceRoute('identity'), '/api/identity/auth/login'),
    ).toBe('/api/auth/login');
    expect(
      toUpstreamPath(findServiceRoute('identity'), '/api/identity/docs-json'),
    ).toBe('/api/docs-json');
  });
});
