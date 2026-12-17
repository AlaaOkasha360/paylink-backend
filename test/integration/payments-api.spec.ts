import { type INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DomainError } from '../../src/lib/error/domain.error';
import { PaymentsController } from '../../src/app/payment-processing/controller/payments.controller';
import { SupportController } from '../../src/app/payment-processing/controller/support.controller';
import { DomainErrorFilter } from '../../src/app/payment-processing/filter/domain-error.filter';
import { PaymentQueryService } from '../../src/app/payment-processing/service/payment-query.service';
import { PaymentSupportService } from '../../src/app/payment-processing/service/payment-support.service';
import { PaymentService } from '../../src/app/payment-processing/service/payment.service';

const body = { billerCode: 'electroco', serviceType: 'ELECTRICITY', billIdentifier: 'M-1', amount: '350.00' };

describe('Payment API (HTTP level)', () => {
  let app: INestApplication;
  const payments = { inquire: jest.fn(), pay: jest.fn() };
  const queries = { getOwn: jest.fn(), listOwn: jest.fn() };
  const support = { getPayment: jest.fn(), block: jest.fn(), unblock: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PaymentsController, SupportController],
      providers: [
        { provide: APP_FILTER, useClass: DomainErrorFilter },
        { provide: PaymentService, useValue: payments },
        { provide: PaymentQueryService, useValue: queries },
        { provide: PaymentSupportService, useValue: support },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());
  beforeEach(() => jest.resetAllMocks());

  it('POST /payments passes the key, the caller and the parsed body to the service', async () => {
    payments.pay.mockResolvedValue({ paymentReference: 'PL-1', status: 'COMPLETED' });
    const response = await request(app.getHttpServer())
      .post('/payments')
      .set('x-account-id', 'acc-1')
      .set('Idempotency-Key', 'key-1')
      .send(body);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ paymentReference: 'PL-1', status: 'COMPLETED' });
    expect(payments.pay).toHaveBeenCalledWith('acc-1', 'key-1', expect.objectContaining({ amount: '350.00' }));
  });

  it('POST /payments without Idempotency-Key reaches the service with an empty key (which it rejects)', async () => {
    payments.pay.mockRejectedValue(new DomainError('IDEMPOTENCY_KEY_INVALID', 'missing'));
    const response = await request(app.getHttpServer()).post('/payments').set('x-account-id', 'acc-1').send(body);

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('IDEMPOTENCY_KEY_INVALID');
    expect(payments.pay).toHaveBeenCalledWith('acc-1', '', expect.anything());
  });

  it('POST /payments with an invalid body is 400 and never reaches the service', async () => {
    const response = await request(app.getHttpServer())
      .post('/payments')
      .set('x-account-id', 'acc-1')
      .set('Idempotency-Key', 'k')
      .send({ ...body, serviceType: 'GAS' });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(payments.pay).not.toHaveBeenCalled();
  });

  it('customer endpoints need x-account-id', async () => {
    const response = await request(app.getHttpServer()).get('/payments');
    expect(response.status).toBe(401);
  });

  it('a reused key with another request is 422', async () => {
    payments.pay.mockRejectedValue(new DomainError('IDEMPOTENCY_KEY_REUSED', 'reused'));
    const response = await request(app.getHttpServer())
      .post('/payments')
      .set('x-account-id', 'acc-1')
      .set('Idempotency-Key', 'k')
      .send(body);
    expect(response.status).toBe(422);
  });

  it('POST /payments/inquire is 200 and creates nothing', async () => {
    payments.inquire.mockResolvedValue({ billAmount: '350.00', serviceFee: '2.50', totalAmount: '352.50' });
    const response = await request(app.getHttpServer())
      .post('/payments/inquire')
      .set('x-account-id', 'acc-1')
      .send(body);
    expect(response.status).toBe(200);
    expect(response.body.totalAmount).toBe('352.50');
    expect(payments.pay).not.toHaveBeenCalled();
  });

  it('GET /payments/:reference and GET /payments use the caller account', async () => {
    queries.getOwn.mockResolvedValue({ paymentReference: 'PL-1' });
    queries.listOwn.mockResolvedValue([]);

    expect((await request(app.getHttpServer()).get('/payments/PL-1').set('x-account-id', 'acc-1')).status).toBe(200);
    expect(queries.getOwn).toHaveBeenCalledWith('acc-1', 'PL-1');

    await request(app.getHttpServer()).get('/payments?limit=5&offset=10').set('x-account-id', 'acc-1');
    expect(queries.listOwn).toHaveBeenCalledWith('acc-1', 5, 10);
  });

  it('GET /payments/:reference of another customer is 404', async () => {
    queries.getOwn.mockRejectedValue(new DomainError('PAYMENT_NOT_FOUND', 'no'));
    expect((await request(app.getHttpServer()).get('/payments/PL-1').set('x-account-id', 'acc-2')).status).toBe(404);
  });

  describe('support endpoints', () => {
    it('refuse a customer (403) and a caller without a role (401)', async () => {
      expect((await request(app.getHttpServer()).get('/support/payments/PL-1').set('x-role', 'CUSTOMER')).status).toBe(403);
      expect((await request(app.getHttpServer()).get('/support/payments/PL-1')).status).toBe(401);
      expect(support.getPayment).not.toHaveBeenCalled();
    });

    it('show a payment to support', async () => {
      support.getPayment.mockResolvedValue({ paymentReference: 'PL-1', history: [] });
      const response = await request(app.getHttpServer()).get('/support/payments/PL-1').set('x-role', 'support');
      expect(response.status).toBe(200);
    });

    it('block with the actor and the reason, and unblock', async () => {
      support.block.mockResolvedValue({ accountId: 'a1', status: 'BLOCKED' });
      support.unblock.mockResolvedValue({ accountId: 'a1', status: 'ACTIVE' });

      const blocked = await request(app.getHttpServer())
        .post('/support/accounts/a1/block')
        .set('x-role', 'ADMIN')
        .set('x-actor-id', 'staff-9')
        .send({ reason: 'fraud report' });
      expect(blocked.status).toBe(200);
      expect(support.block).toHaveBeenCalledWith('a1', 'staff-9', 'fraud report');

      await request(app.getHttpServer()).post('/support/accounts/a1/unblock').set('x-role', 'SUPPORT').send({ reason: 'cleared' });
      expect(support.unblock).toHaveBeenCalledWith('a1', 'SUPPORT', 'cleared');
    });

    it('block without a reason is 400', async () => {
      const response = await request(app.getHttpServer()).post('/support/accounts/a1/block').set('x-role', 'ADMIN').send({});
      expect(response.status).toBe(400);
    });
  });

  it('documents the 7 Member 2 endpoints in Swagger', () => {
    const document = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('PayLink API').setVersion('0.0.1').build());
    const expected: Array<[string, 'get' | 'post']> = [
      ['/payments/inquire', 'post'],
      ['/payments', 'post'],
      ['/payments/{reference}', 'get'],
      ['/payments', 'get'],
      ['/support/payments/{reference}', 'get'],
      ['/support/accounts/{id}/block', 'post'],
      ['/support/accounts/{id}/unblock', 'post'],
    ];
    for (const [path, method] of expected) expect(document.paths[path]?.[method]).toBeDefined();
  });
});
