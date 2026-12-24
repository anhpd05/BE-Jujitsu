import {
  adminProfileToHash,
  readAdminProfileHash,
  readUserProfileHash,
  userProfileToHash,
} from './profile-cache';
import type { IAdminProfile, IUserProfile } from './types/auth.types';

const userWithoutOptionals: IUserProfile = {
  id: 'us_1',
  email: 'user@gmail.com',
  full_name: 'User',
  phone: null,
  avatar_url: null,
  status: 'ACTIVE',
};

const admin: IAdminProfile = {
  id: 'ad_1',
  email: 'admin@gmail.com',
  full_name: 'Admin',
  status: 'ACTIVE',
  role: 'EDITOR',
  permissions: [
    {
      id: 3,
      code: 'NEWS_CREATE',
      app_service: 'identity',
      module: 'news',
      method: 'POST',
      path: '/news',
      name: 'Tạo tin',
    },
  ],
};

describe('profile-cache', () => {
  it('phone, avatar_url null không ghi field, đọc lại vẫn là null (không thành chuỗi "null")', () => {
    const hash = userProfileToHash(userWithoutOptionals);
    expect(hash).not.toHaveProperty('phone');
    expect(hash).not.toHaveProperty('avatar_url');
    expect(readUserProfileHash(hash)).toEqual(userWithoutOptionals);
  });

  it.each([{ phone: '0912345678' }, { avatar_url: 'https://x.test/a.jpg' }])(
    'chỉ có %o thì đọc lại đúng',
    (optional) => {
      const user = { ...userWithoutOptionals, ...optional };
      expect(readUserProfileHash(userProfileToHash(user))).toEqual(user);
    },
  );

  it('admin: permissions ghi JSON, đọc lại đúng danh sách', () => {
    const hash = adminProfileToHash(admin);
    expect(typeof hash.permissions).toBe('string');
    expect(readAdminProfileHash(hash)).toEqual(admin);
  });

  it('Hash rỗng (chưa có cache) hoặc thiếu field → null', () => {
    expect(readUserProfileHash({})).toBeNull();
    expect(readAdminProfileHash({ id: 'ad_1', email: 'a@x.com' })).toBeNull();
  });

  it('permissions sai dạng → null để đọc lại DB', () => {
    const hash = { ...adminProfileToHash(admin), permissions: '[{"id":"3"}]' };
    expect(readAdminProfileHash(hash)).toBeNull();
  });

  it('hash cũ có quyền thiếu code → null để đọc lại DB', () => {
    const oldPermissions = JSON.stringify([
      { id: 3, module: 'news', method: 'POST', path: '/news', name: 'Tạo tin' },
    ]);
    const hash = { ...adminProfileToHash(admin), permissions: oldPermissions };
    expect(readAdminProfileHash(hash)).toBeNull();
  });
});
