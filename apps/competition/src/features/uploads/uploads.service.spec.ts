import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { signCloudinaryParams } from '@org/configuration/cloudinary';
import { UploadsService } from './uploads.service';

const fakeConfig = (values: Record<string, string>) =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

const FULL_ENV = {
  CLOUDINARY_CLOUD_NAME: 'demo',
  CLOUDINARY_API_KEY: '123456',
  CLOUDINARY_API_SECRET: 'abcd',
};

describe('signCloudinaryParams', () => {
  it('băm SHA-1 của "tên=giá trị" sắp theo tên, nối "&", rồi nối thẳng API secret', () => {
    // Giá trị tính độc lập: printf 'public_id=sample&timestamp=1315060510abcd' | sha1sum
    expect(
      signCloudinaryParams(
        { timestamp: 1315060510, public_id: 'sample' },
        'abcd',
      ),
    ).toBe('c3470533147774275dd37996cc4d0e68fd03cd4f');
  });
});

describe('UploadsService', () => {
  it('ký đúng thư mục, đuôi file và thời điểm của loại ảnh', () => {
    const result = new UploadsService(fakeConfig(FULL_ENV)).signImageUpload(
      'athlete_avatar',
      1_700_000_000_500,
    );
    expect(result).toMatchObject({
      upload_url: 'https://api.cloudinary.com/v1_1/demo/image/upload',
      api_key: '123456',
      timestamp: 1_700_000_000,
      folder: 'vimma/athletes/avatar',
      allowed_formats: 'jpg,jpeg,png,webp',
    });
    expect(result.signature).toBe(
      signCloudinaryParams(
        {
          allowed_formats: 'jpg,jpeg,png,webp',
          folder: 'vimma/athletes/avatar',
          timestamp: 1_700_000_000,
        },
        'abcd',
      ),
    );
  });

  it('ảnh khác CCCD không có type (ảnh công khai như cũ)', () => {
    const result = new UploadsService(fakeConfig(FULL_ENV)).signImageUpload(
      'event_poster',
    );
    expect(result).not.toHaveProperty('type');
  });

  it('ảnh CCCD ký thêm type=authenticated (ảnh riêng tư)', () => {
    const result = new UploadsService(fakeConfig(FULL_ENV)).signImageUpload(
      'athlete_cccd',
      1_700_000_000_500,
    );
    expect(result).toMatchObject({
      folder: 'vimma/athletes/cccd',
      type: 'authenticated',
    });
    expect(result.signature).toBe(
      signCloudinaryParams(
        {
          allowed_formats: 'jpg,jpeg,png,webp',
          folder: 'vimma/athletes/cccd',
          timestamp: 1_700_000_000,
          type: 'authenticated',
        },
        'abcd',
      ),
    );
  });

  it('thiếu khóa Cloudinary thì 503 UPLOAD_NOT_CONFIGURED', () => {
    const service = new UploadsService(
      fakeConfig({ ...FULL_ENV, CLOUDINARY_API_SECRET: '' }),
    );
    expect(() => service.signImageUpload('product')).toThrow(
      ServiceUnavailableException,
    );
  });
});
