// Gửi thông báo đẩy (push) tới app của fan qua Firebase Cloud Messaging (FCM).
// Dùng: constructor(private readonly push: PushSender) {} rồi this.push.sendToTopic('event_12', { title, body, data }).
// App mobile tự đăng ký topic (subscribeToTopic) nên BE không cần lưu token thiết bị.
import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { cert, initializeApp } from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';

// Một thông báo đẩy. `data` chỉ nhận chuỗi (luật của FCM); app đọc data để mở đúng màn khi fan bấm vào thông báo.
export interface IPushMessage {
  title: string;
  body: string;
  imageUrl?: string;
  data: Record<string, string>;
}

// Hợp đồng gửi push; feature chỉ biết lớp này, không biết đang gửi thật (FCM) hay chỉ ghi log (máy dev).
export abstract class PushSender {
  // Gửi một thông báo tới mọi thiết bị đã đăng ký `topic`; FCM từ chối (sai khóa, topic sai dạng, mạng) thì ném lỗi.
  abstract sendToTopic(topic: string, message: IPushMessage): Promise<void>;
}

// Gửi thật qua FCM bằng service account của project Firebase.
export class FcmPushSender extends PushSender {
  constructor(private readonly messaging: Messaging) {
    super();
  }

  // Gửi tới topic; Android ưu tiên cao để thông báo hiện ngay cả khi máy đang tiết kiệm pin.
  async sendToTopic(topic: string, message: IPushMessage): Promise<void> {
    await this.messaging.send({
      topic,
      notification: {
        title: message.title,
        body: message.body,
        imageUrl: message.imageUrl,
      },
      data: message.data,
      android: { priority: 'high' },
    });
  }
}

// Không gửi gì, chỉ ghi log: dùng khi PUSH_ENABLED=false (máy dev chưa có khóa Firebase) để code gửi vẫn chạy được.
export class LogOnlyPushSender extends PushSender {
  private readonly logger = new Logger('Push');

  // Ghi ra log topic và tiêu đề thay cho việc gửi thật.
  async sendToTopic(topic: string, message: IPushMessage): Promise<void> {
    this.logger.log(
      `[PUSH_ENABLED=false] topic=${topic} title="${message.title}" data=${JSON.stringify(message.data)}`,
    );
  }
}

// Tạo PushSender theo env: PUSH_ENABLED=true thì đọc file service account ở FIREBASE_SERVICE_ACCOUNT_PATH và gửi thật.
export function createPushSender(config: ConfigService): PushSender {
  if (!config.get<boolean>('PUSH_ENABLED')) return new LogOnlyPushSender();
  const app = initializeApp({
    credential: cert(
      config.getOrThrow<string>('FIREBASE_SERVICE_ACCOUNT_PATH'),
    ),
  });
  return new FcmPushSender(getMessaging(app));
}

@Global() // import một lần ở app.module, mọi service xin được PushSender
@Module({
  providers: [
    {
      provide: PushSender,
      inject: [ConfigService],
      useFactory: createPushSender,
    },
  ],
  exports: [PushSender],
})
export class PushModule {}
