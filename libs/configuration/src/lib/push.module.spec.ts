import { ConfigService } from '@nestjs/config';
import { cert, initializeApp } from 'firebase-admin/app';
import {
  createPushSender,
  FcmPushSender,
  LogOnlyPushSender,
  parseServiceAccountBase64,
} from './push.module';

jest.mock('firebase-admin/app', () => ({
  cert: jest.fn((credential: unknown) => ({ credential })),
  initializeApp: jest.fn(() => ({})),
}));
jest.mock('firebase-admin/messaging', () => ({
  getMessaging: jest.fn(() => ({ send: jest.fn() })),
}));

// Service account giả, đủ 3 trường firebase-admin cần; mã hóa base64 như cách điền vào Coolify.
const ACCOUNT = {
  type: 'service_account',
  project_id: 'demo-project',
  client_email: 'push@demo-project.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n',
};
const toBase64 = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64');

const configOf = (env: Record<string, unknown>) =>
  new ConfigService(env) as ConfigService;

describe('parseServiceAccountBase64', () => {
  it('đọc base64 của file JSON thành service account', () => {
    expect(parseServiceAccountBase64(toBase64(ACCOUNT))).toEqual({
      projectId: 'demo-project',
      clientEmail: 'push@demo-project.iam.gserviceaccount.com',
      privateKey: ACCOUNT.private_key,
    });
  });

  it('không phải JSON → lỗi nói rõ, không lộ nội dung', () => {
    const notJson = Buffer.from('khong-phai-json').toString('base64');
    expect(() => parseServiceAccountBase64(notJson)).toThrow(
      'FIREBASE_SERVICE_ACCOUNT_BASE64 không phải base64 của một file JSON',
    );
  });

  it('thiếu trường → lỗi liệt kê trường thiếu', () => {
    const { private_key: _missing, ...withoutKey } = ACCOUNT;
    expect(() => parseServiceAccountBase64(toBase64(withoutKey))).toThrow(
      'FIREBASE_SERVICE_ACCOUNT_BASE64 thiếu trường private_key',
    );
  });
});

describe('createPushSender', () => {
  beforeEach(() => jest.clearAllMocks());

  it('PUSH_ENABLED=false → chỉ ghi log, không khởi tạo Firebase', () => {
    expect(createPushSender(configOf({ PUSH_ENABLED: false }))).toBeInstanceOf(
      LogOnlyPushSender,
    );
    expect(initializeApp).not.toHaveBeenCalled();
  });

  it('có khóa base64 → dùng khóa đó, bỏ qua đường dẫn file', () => {
    const sender = createPushSender(
      configOf({
        PUSH_ENABLED: true,
        FIREBASE_SERVICE_ACCOUNT_BASE64: toBase64(ACCOUNT),
        FIREBASE_SERVICE_ACCOUNT_PATH: '/run/keys/firebase-sa.json',
      }),
    );
    expect(sender).toBeInstanceOf(FcmPushSender);
    expect(cert).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'demo-project' }),
    );
  });

  it('không có khóa base64 → đọc file ở FIREBASE_SERVICE_ACCOUNT_PATH', () => {
    createPushSender(
      configOf({
        PUSH_ENABLED: true,
        FIREBASE_SERVICE_ACCOUNT_PATH: 'keys/competition/firebase-sa.json',
      }),
    );
    expect(cert).toHaveBeenCalledWith('keys/competition/firebase-sa.json');
  });
});
