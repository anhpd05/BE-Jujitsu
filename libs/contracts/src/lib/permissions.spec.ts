import {
  ALL_PERMISSIONS,
  PERMISSION_APP_SERVICE_MAX_LENGTH,
  PERMISSION_CODE_MAX_LENGTH,
  PERMISSION_METHODS,
  PERMISSION_MODULE_MAX_LENGTH,
  PERMISSION_NAME_MAX_LENGTH,
  PERMISSION_PATH_MAX_LENGTH,
  findMissingRequires,
  isPermissionCode,
  type IPermissionDef,
} from './permissions.js';

// Danh mục sai luật thì test đỏ ngay, trước khi app nào khởi động.
const entries: [string, IPermissionDef][] = Object.entries(ALL_PERMISSIONS);

describe('danh mục quyền ALL_PERMISSIONS', () => {
  it('code viết hoa, đủ ngắn và không trùng tham số đặc biệt của @AdminRoute', () => {
    for (const [code] of entries) {
      expect(code).toMatch(/^[A-Z][A-Z0-9_]*$/);
      expect(code.length).toBeLessThanOrEqual(PERMISSION_CODE_MAX_LENGTH);
      expect(['ANY_ADMIN', 'SUPER_ADMIN']).not.toContain(code);
    }
  });

  it('method hợp lệ; appService, module, name không rỗng và vừa độ dài cột', () => {
    for (const [, def] of entries) {
      expect(PERMISSION_METHODS).toContain(def.method);
      expect(def.appService.length).toBeGreaterThan(0);
      expect(def.appService.length).toBeLessThanOrEqual(
        PERMISSION_APP_SERVICE_MAX_LENGTH,
      );
      expect(def.module.length).toBeGreaterThan(0);
      expect(def.module.length).toBeLessThanOrEqual(
        PERMISSION_MODULE_MAX_LENGTH,
      );
      expect(def.name.length).toBeGreaterThan(0);
      expect(def.name.length).toBeLessThanOrEqual(PERMISSION_NAME_MAX_LENGTH);
    }
  });

  it('path bắt đầu bằng "/", vừa độ dài cột và không chứa tiền tố /api', () => {
    for (const [, def] of entries) {
      expect(def.path.startsWith('/')).toBe(true);
      expect(def.path.length).toBeLessThanOrEqual(PERMISSION_PATH_MAX_LENGTH);
      expect(def.path.startsWith('/api/')).toBe(false);
      expect(def.path).not.toBe('/api');
    }
  });

  it('luật prefix: identity bắt đầu /admin/, service khác bắt đầu /<appService>/admin/', () => {
    for (const [, def] of entries) {
      const expectedPrefix =
        def.appService === 'identity' ? '/admin/' : `/${def.appService}/admin/`;
      expect(def.path.startsWith(expectedPrefix)).toBe(true);
    }
  });

  it('không có 2 quyền cùng method và path', () => {
    const keys = entries.map(([, def]) => `${def.method} ${def.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('mọi code trong requires có trong danh mục và khác chính nó', () => {
    for (const [code, def] of entries) {
      for (const need of def.requires ?? []) {
        expect(isPermissionCode(need)).toBe(true);
        expect(need).not.toBe(code);
      }
    }
  });

  it('requires đã đủ bắc cầu', () => {
    for (const [, def] of entries) {
      const own = def.requires ?? [];
      for (const need of own) {
        const needDef: IPermissionDef | undefined = Object.entries(
          ALL_PERMISSIONS,
        ).find(([code]) => code === need)?.[1];
        for (const deeper of needDef?.requires ?? []) {
          expect(own).toContain(deeper);
        }
      }
    }
  });
});

describe('findMissingRequires', () => {
  it('trả quyền thiếu phụ thuộc', () => {
    expect(findMissingRequires(['USERS_UPDATE'])).toEqual([
      { code: 'USERS_UPDATE', requires: ['USERS_LIST', 'USERS_DETAIL'] },
    ]);
  });

  it('trả rỗng khi đủ, khi code không có trong danh mục, khi danh sách rỗng', () => {
    expect(
      findMissingRequires(['USERS_LIST', 'USERS_DETAIL', 'USERS_UPDATE']),
    ).toEqual([]);
    expect(findMissingRequires(['KHONG_CO'])).toEqual([]);
    expect(findMissingRequires([])).toEqual([]);
  });
});

describe('isPermissionCode', () => {
  it('chỉ nhận code của danh mục, không nhận thuộc tính của Object', () => {
    expect(isPermissionCode('USERS_LIST')).toBe(true);
    expect(isPermissionCode('toString')).toBe(false);
  });
});
