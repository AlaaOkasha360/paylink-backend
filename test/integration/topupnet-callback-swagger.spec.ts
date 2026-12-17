import type { AddressInfo } from 'node:net';
import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { BillerIntegrationModule } from '../../src/app/biller-integration/biller-integration.module';
import { loadPayLinkConfig } from '../../src/lib/config/app.config';

describe('Swagger OpenAPI documentation for BillerIntegrationModule', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          load: [loadPayLinkConfig],
        }),
        BillerIntegrationModule,
      ],
    }).compile();

    app = moduleRef.createNestApplication();

    const swaggerConfig = new DocumentBuilder()
      .setTitle('PayLink API')
      .setDescription('Bill-payment and wallet platform backend')
      .setVersion('0.0.1')
      .build();

    SwaggerModule.setup('docs', app, () =>
      SwaggerModule.createDocument(app, swaggerConfig),
    );

    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves Swagger UI at /docs and documents POST /callbacks/topupnet with full schemas at /docs-json', async () => {
    const uiRes = await fetch(`${baseUrl}/docs`);
    expect(uiRes.status).toBe(200);
    const uiHtml = await uiRes.text();
    expect(uiHtml.toLowerCase()).toContain('swagger');

    const jsonRes = await fetch(`${baseUrl}/docs-json`);
    expect(jsonRes.status).toBe(200);
    const openApi = (await jsonRes.json()) as {
      paths: Record<string, Record<string, { tags?: string[]; summary?: string }>>;
      components?: {
        schemas?: Record<string, { properties?: Record<string, unknown>; required?: string[] }>;
      };
    };

    const callbackOp = openApi.paths['/callbacks/topupnet']?.post;
    expect(callbackOp).toBeDefined();
    expect(callbackOp?.tags).toContain('callbacks');
    expect(callbackOp?.summary).toContain('TopUpNet');

    const reqSchema = openApi.components?.schemas?.TopUpNetCallbackDto;
    expect(reqSchema?.properties).toHaveProperty('reference');
    expect(reqSchema?.properties).toHaveProperty('status');

    const resSchema = openApi.components?.schemas?.TopUpNetCallbackResponseDto;
    expect(resSchema?.properties).toHaveProperty('acknowledged');
    expect(resSchema?.properties).toHaveProperty('result');
    expect(resSchema?.properties).toHaveProperty('duplicate');
  });
});
