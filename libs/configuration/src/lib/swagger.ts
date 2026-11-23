// Mỗi service tự sinh tài liệu từ controller/DTO của chính nó; gateway chỉ gom các file JSON lên một trang /api/docs.
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

// Gọi sau app.setGlobalPrefix(...). Mở /<prefix>/docs (giao diện) và /<prefix>/docs-json (file gateway tải về).
export function setupSwagger(app: INestApplication, service: string): void {
  const config = new DocumentBuilder()
    .setTitle(`ViJJ ${service} API`)
    // "Try it out" gọi qua gateway (/api/<service>/...), giống đường FE gọi thật, dù service đặt prefix nào.
    .addServer(`/api/${service}`)
    .addBearerAuth() // nút Authorize: dán access token một lần
    // Áp cho mọi route, để "Try it out" luôn gửi Authorization mà không phải gắn @ApiBearerAuth từng controller.
    // Route @Public nhận thừa header thì guard bỏ qua.
    .addSecurityRequirements('bearer')
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    ignoreGlobalPrefix: true, // prefix đã nằm trong server ở trên, không lặp lại trong từng path
  });
  SwaggerModule.setup('docs', app, document, {
    useGlobalPrefix: true,
    swaggerOptions: {
      tryItOutEnabled: true, // mở API là điền và Execute được ngay, không phải bấm "Try it out"
      persistAuthorization: true, // giữ token đã dán ở nút Authorize khi tải lại trang
    },
  });
}
