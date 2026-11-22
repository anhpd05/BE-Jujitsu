import { Controller, Get, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { setupSwagger } from './swagger';

@Controller('items')
class ItemsController {
  @Get()
  list() {
    return [];
  }
}

interface IOpenApiDoc {
  servers: unknown;
  security: unknown;
  components: { securitySchemes?: Record<string, unknown> };
  paths: Record<string, unknown>;
}

// Dựng app thử với prefix và tên service cho trước, gọi setupSwagger rồi tải docs-json về để kiểm.
async function fetchSwaggerDocument(prefix: string, service: string) {
  const moduleRef = await Test.createTestingModule({
    controllers: [ItemsController],
  }).compile();
  const app: INestApplication = moduleRef.createNestApplication({
    logger: false,
  });
  app.setGlobalPrefix(prefix);
  setupSwagger(app, service);
  await app.listen(0, '127.0.0.1');
  try {
    const res = await fetch(`${await app.getUrl()}/${prefix}/docs-json`);
    return { status: res.status, body: (await res.json()) as IOpenApiDoc };
  } finally {
    await app.close();
  }
}

describe('setupSwagger', () => {
  it('mở docs-json dưới prefix của service, Try it out gọi qua /api/<service>', async () => {
    const { status, body } = await fetchSwaggerDocument(
      'api/competition',
      'competition',
    );
    expect(status).toBe(200);
    expect(body.servers).toEqual([{ url: '/api/competition' }]);
    expect(Object.keys(body.paths)).toEqual(['/items']);
  });

  it('service còn prefix "api" vẫn ra cùng đường gọi qua gateway', async () => {
    const { body } = await fetchSwaggerDocument('api', 'identity');
    expect(body.servers).toEqual([{ url: '/api/identity' }]);
    expect(Object.keys(body.paths)).toEqual(['/items']);
  });

  it('mọi route khai cần Bearer token, nên Try it out gửi token đã dán ở Authorize', async () => {
    const { body } = await fetchSwaggerDocument('api/commerce', 'commerce');
    expect(body.security).toEqual([{ bearer: [] }]);
    expect(body.components.securitySchemes?.['bearer']).toMatchObject({
      type: 'http',
      scheme: 'bearer',
    });
  });
});
