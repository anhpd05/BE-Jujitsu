import type { ConfigService } from '@nestjs/config';
import { signCloudinaryParams } from '@org/configuration/cloudinary';
import { CccdImageService, stripCccdSignature } from './cccd-image.service';

const fakeConfig = (values: Record<string, string>) =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

const ENV = {
  CLOUDINARY_CLOUD_NAME: 'demo',
  CLOUDINARY_API_KEY: '123456',
  CLOUDINARY_API_SECRET: 'abcd',
};
// secure_url Cloudinary trả khi tải ảnh riêng tư (có chữ ký s--…--) và link đã bỏ chữ ký lưu trong DB.
const SIGNED =
  'https://res.cloudinary.com/demo/image/authenticated/s--AbC_12-x--/v1700000000/vimma/athletes/cccd/mat-truoc.jpg';
const STORED =
  'https://res.cloudinary.com/demo/image/authenticated/v1700000000/vimma/athletes/cccd/mat-truoc.jpg';

describe('stripCccdSignature', () => {
  it('bỏ đoạn chữ ký s--…-- của ảnh riêng tư', () => {
    expect(stripCccdSignature(SIGNED)).toBe(STORED);
  });

  it('giữ nguyên link đã bỏ chữ ký, ảnh cũ để công khai, null và undefined', () => {
    const publicUrl =
      'https://res.cloudinary.com/demo/image/upload/v1/vimma/athletes/cccd/cu.jpg';
    expect(stripCccdSignature(STORED)).toBe(STORED);
    expect(stripCccdSignature(publicUrl)).toBe(publicUrl);
    expect(stripCccdSignature(null)).toBeNull();
    expect(stripCccdSignature(undefined)).toBeUndefined();
  });
});

describe('CccdImageService.toViewUrl', () => {
  const service = new CccdImageService(fakeConfig(ENV));
  const nowMs = 1_700_000_000_900;

  it('ảnh riêng tư → link tải API download có chữ ký, hết hạn sau 10 phút', () => {
    const url = new URL(service.toViewUrl(STORED, nowMs) as string);
    expect(url.origin + url.pathname).toBe(
      'https://api.cloudinary.com/v1_1/demo/image/download',
    );
    const params = Object.fromEntries(url.searchParams);
    expect(params).toMatchObject({
      public_id: 'vimma/athletes/cccd/mat-truoc',
      format: 'jpg',
      type: 'authenticated',
      timestamp: '1700000000',
      expires_at: '1700000600',
      api_key: '123456',
    });
    expect(params['signature']).toBe(
      signCloudinaryParams(
        {
          public_id: 'vimma/athletes/cccd/mat-truoc',
          format: 'jpg',
          type: 'authenticated',
          timestamp: 1_700_000_000,
          expires_at: 1_700_000_600,
        },
        'abcd',
      ),
    );
    // Không lộ API secret trong link.
    expect(url.toString()).not.toContain('abcd');
  });

  it('link còn chữ ký s--…-- cũng ký được (cùng public_id)', () => {
    const url = new URL(service.toViewUrl(SIGNED, nowMs) as string);
    expect(url.searchParams.get('public_id')).toBe(
      'vimma/athletes/cccd/mat-truoc',
    );
  });

  it('ảnh cũ để công khai hoặc link khác → trả nguyên; không có ảnh → null', () => {
    const publicUrl =
      'https://res.cloudinary.com/demo/image/upload/v1/vimma/athletes/cccd/cu.jpg';
    expect(service.toViewUrl(publicUrl)).toBe(publicUrl);
    expect(service.toViewUrl('https://example.vn/cccd.jpg')).toBe(
      'https://example.vn/cccd.jpg',
    );
    expect(service.toViewUrl(null)).toBeNull();
  });

  it('thiếu khóa Cloudinary hoặc ảnh của cloud khác → null (không trả link không mở được)', () => {
    expect(
      new CccdImageService(
        fakeConfig({ ...ENV, CLOUDINARY_API_SECRET: '' }),
      ).toViewUrl(STORED),
    ).toBeNull();
    expect(
      new CccdImageService(
        fakeConfig({ ...ENV, CLOUDINARY_CLOUD_NAME: 'khac' }),
      ).toViewUrl(STORED),
    ).toBeNull();
  });
});
