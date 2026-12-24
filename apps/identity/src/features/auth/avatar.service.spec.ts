import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { AvatarService } from './avatar.service';

const ENV = {
  CLOUDINARY_CLOUD_NAME: 'demo',
  CLOUDINARY_API_KEY: '123456',
  CLOUDINARY_API_SECRET: 'abcd',
};
const OWN_PATH = 'v1700000000/vimma/users/avatar/us_1';
const CLOUD = 'https://res.cloudinary.com/demo/image/upload';

const createService = (values: Record<string, string> = ENV) =>
  new AvatarService({
    get: (key: string) => values[key],
  } as unknown as ConfigService);

describe('AvatarService', () => {
  it('ký đúng ảnh của fan, chữ ký phủ mọi tham số app gửi lên Cloudinary', () => {
    expect(createService().signUpload('us_1', 1_700_000_000_500)).toEqual({
      upload_url: 'https://api.cloudinary.com/v1_1/demo/image/upload',
      api_key: '123456',
      allowed_formats: 'jpg,jpeg,png,webp',
      folder: 'vimma/users/avatar',
      overwrite: 'true',
      public_id: 'us_1',
      timestamp: 1_700_000_000,
      // Tính độc lập bằng sha1sum trên chuỗi tham số sắp theo tên + API secret
      signature: '8272d7424e73f94c1582eff8362c842de311eb7e',
      max_bytes: 4 * 1024 * 1024,
    });
  });

  it.each(['jpg', 'jpeg', 'png', 'webp'])('nhận ảnh .%s của mình', (ext) => {
    expect(() =>
      createService().assertOwnUrl('us_1', `${CLOUD}/${OWN_PATH}.${ext}`),
    ).not.toThrow();
  });

  it.each([
    ['trang khác', `https://evil.test/${OWN_PATH}.jpg`],
    ['http', `${CLOUD.replace('https', 'http')}/${OWN_PATH}.jpg`],
    [
      'cloud khác',
      `https://res.cloudinary.com/other/image/upload/${OWN_PATH}.jpg`,
    ],
    ['ảnh của fan khác', `${CLOUD}/v1/vimma/users/avatar/us_2.jpg`],
    ['id fan dài hơn', `${CLOUD}/v1/vimma/users/avatar/us_12.jpg`],
    ['thư mục khác', `${CLOUD}/v1/vimma/products/us_1.jpg`],
    ['đuôi file khác', `${CLOUD}/${OWN_PATH}.svg`],
    ['có thêm query', `${CLOUD}/${OWN_PATH}.jpg?x=1`],
    ['chuỗi rỗng', ''],
  ])('từ chối link %s', (_name, url) => {
    expect(() => createService().assertOwnUrl('us_1', url)).toThrow(
      BadRequestException,
    );
  });

  it.each(Object.keys(ENV))('thiếu %s thì xin chữ ký trả 503', (key) => {
    expect(() =>
      createService({ ...ENV, [key]: '' }).signUpload('us_1'),
    ).toThrow(ServiceUnavailableException);
  });
});
