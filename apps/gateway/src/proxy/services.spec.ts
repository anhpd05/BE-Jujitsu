import { belongsTo, SERVICE_ROUTES, upstreamPath } from './services';

const route = (name: string) => {
  const found = SERVICE_ROUTES.find((r) => r.name === name);
  if (!found) throw new Error(`thiếu route ${name}`);
  return found;
};

describe('belongsTo', () => {
  it('nhận path của đúng service, kể cả khi có query', () => {
    expect(belongsTo(route('competition'), '/api/competition')).toBe(true);
    expect(belongsTo(route('competition'), '/api/competition/samples')).toBe(
      true,
    );
    expect(belongsTo(route('competition'), '/api/competition?x=1')).toBe(true);
  });

  it('không nhận tên service dài hơn hay path của gateway', () => {
    expect(belongsTo(route('identity'), '/api/identityx/auth')).toBe(false);
    expect(belongsTo(route('identity'), '/api/docs')).toBe(false);
  });
});

describe('upstreamPath', () => {
  it('giữ nguyên path cho service đã có prefix api/<tên>', () => {
    expect(upstreamPath(route('commerce'), '/api/commerce/docs-json')).toBe(
      '/api/commerce/docs-json',
    );
  });

  it('bỏ /identity khi identity còn prefix api', () => {
    expect(upstreamPath(route('identity'), '/api/identity/auth/login')).toBe(
      '/api/auth/login',
    );
    expect(upstreamPath(route('identity'), '/api/identity/docs-json')).toBe(
      '/api/docs-json',
    );
  });
});
