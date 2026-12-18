import { BadRequestException } from '@nestjs/common';

import type { DomainEventBus } from '../../../lib/event/domain-event-bus.port';
import { Money } from '../../../lib/utils/money';
import type { AuditPort } from '../../audit/interface/audit.port';
import type { PaymentResultPort } from '../../payment-processing/interface/payment-result.port';
import { DiscrepancyType } from '../enum/reconciliation.enum';
import type {
  PayLinkPaymentSnapshot,
  ReconciliationPaymentLookupPort,
} from '../interface/reconciliation-payment-lookup.port';
import type { SettlementRecordEntity } from '../model/settlement-record.entity';
import type {
  SaveSettlementRecordInput,
  SettlementRecordRepository,
} from '../repository/settlement-record.repository';
import { ReconciliationService } from './reconciliation.service';
import {
  RECONCILIATION_CONSUMER,
  SettlementUploadedObserver,
} from './settlement-uploaded.observer';

describe('ReconciliationService & SettlementUploadedObserver', () => {
  let service: ReconciliationService;
  let storedRecords: SettlementRecordEntity[];
  let seq: number;
  let paymentSnapshots: PayLinkPaymentSnapshot[];

  let settlementRecordRepository: SettlementRecordRepository;
  let paymentLookup: ReconciliationPaymentLookupPort;
  let auditPort: { record: jest.Mock };
  let eventBus: { publish: jest.Mock; subscribe: jest.Mock };
  let paymentResultPort: { applyBillerResult: jest.Mock };

  beforeEach(() => {
    storedRecords = [];
    seq = 0;
    paymentSnapshots = [];

    settlementRecordRepository = {
      saveIdempotent: jest.fn(
        async (records: ReadonlyArray<SaveSettlementRecordInput>) => {
          const inserted: SettlementRecordEntity[] = [];
          let skippedDuplicates = 0;

          for (const record of records) {
            const exists = storedRecords.some(
              (r) =>
                r.billerId === record.billerId &&
                r.settlementDate === record.settlementDate &&
                r.paymentReference === record.paymentReference,
            );
            if (exists) {
              skippedDuplicates += 1;
              continue;
            }
            seq += 1;
            const entity: SettlementRecordEntity = {
              id: `set-${seq}`,
              ...record,
              processedAt: new Date('2026-12-17T01:00:00Z'),
            };
            storedRecords.push(entity);
            inserted.push(entity);
          }

          return { inserted, skippedDuplicates };
        },
      ),
      findByDate: jest.fn(async (date: string, billerId?: string) =>
        storedRecords.filter(
          (r) =>
            r.settlementDate === date &&
            (!billerId || r.billerId === billerId),
        ),
      ),
    } as unknown as SettlementRecordRepository;

    paymentLookup = {
      findPaymentsForBillerDate: jest.fn(async () => paymentSnapshots),
    };

    auditPort = { record: jest.fn().mockResolvedValue(undefined) };
    eventBus = {
      publish: jest.fn().mockResolvedValue(undefined),
      subscribe: jest.fn(),
    };
    paymentResultPort = {
      applyBillerResult: jest.fn().mockResolvedValue('APPLIED'),
    };

    service = new ReconciliationService(
      settlementRecordRepository,
      paymentLookup,
      auditPort as unknown as AuditPort,
      eventBus as unknown as DomainEventBus,
      paymentResultPort as unknown as PaymentResultPort,
    );
  });

  it('flags all discrepancy types, resolves Unknown via PaymentResultPort, and publishes SettlementUploaded', async () => {
    paymentSnapshots = [
      {
        paymentReference: 'PAY-MATCH',
        billAmount: Money.fromDecimalString('350.00'),
        status: 'COMPLETED',
      },
      {
        paymentReference: 'PAY-AMT-DIFF',
        billAmount: Money.fromDecimalString('200.00'),
        status: 'COMPLETED',
      },
      {
        paymentReference: 'PAY-UNKNOWN',
        billAmount: Money.fromDecimalString('150.00'),
        status: 'UNKNOWN',
      },
      {
        paymentReference: 'PAY-MISSING-FILE',
        billAmount: Money.fromDecimalString('80.00'),
        status: 'COMPLETED',
      },
    ];

    const csv = [
      'payment_reference,amount,status',
      'PAY-MATCH,350.00,COMPLETED',
      'PAY-AMT-DIFF,199.00,COMPLETED',
      'PAY-UNKNOWN,150.00,COMPLETED',
      'PAY-MISSING-PAYLINK,50.00,COMPLETED',
    ].join('\n');

    const result = await service.uploadAndReconcile({
      billerId: 'biller-electroco',
      billerCode: 'electroco',
      settlementDate: '2026-12-17',
      csvContent: csv,
      actorId: 'support-1',
    });

    expect(result.insertedCount).toBe(5);
    expect(result.resolvedUnknownCount).toBe(1);
    expect(paymentResultPort.applyBillerResult).toHaveBeenCalledTimes(1);
    expect(paymentResultPort.applyBillerResult).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: 'PAY-UNKNOWN',
        outcome: 'COMPLETED',
        source: 'SETTLEMENT',
      }),
    );

    const report = await service.getDifferenceReport('2026-12-17');
    expect(report.totalRecords).toBe(5);
    expect(report.matchedCount).toBe(2);
    expect(report.discrepancyCount).toBe(3);
    expect(report.byDiscrepancyType[DiscrepancyType.AMOUNT_MISMATCH]).toBe(1);
    expect(report.byDiscrepancyType[DiscrepancyType.MISSING_IN_FILE]).toBe(1);
    expect(report.byDiscrepancyType[DiscrepancyType.MISSING_IN_PAYLINK]).toBe(
      1,
    );

    expect(auditPort.record).toHaveBeenCalledTimes(1);
    expect(eventBus.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'SettlementUploaded',
        billerCode: 'electroco',
        settlementDate: '2026-12-17',
      }),
    );
  });

  describe('an Unknown payment that the file does not list (US-37 AC2)', () => {
    const upload = (settlementDate: string) => {
      paymentSnapshots = [
        {
          paymentReference: 'PAY-LOST',
          billAmount: Money.fromDecimalString('125.50'),
          status: 'UNKNOWN',
        },
      ];
      return service.uploadAndReconcile({
        billerId: 'biller-electroco',
        billerCode: 'electroco',
        settlementDate,
        csvContent: 'payment_reference,amount,status\nPAY-OTHER,10.00,COMPLETED',
      });
    };

    it('fails the payment, which releases the hold, and shows it in the report', async () => {
      const result = await upload('2026-12-17');

      expect(paymentResultPort.applyBillerResult).toHaveBeenCalledTimes(1);
      expect(paymentResultPort.applyBillerResult).toHaveBeenCalledWith(
        expect.objectContaining({
          reference: 'PAY-LOST',
          outcome: 'FAILED',
          source: 'SETTLEMENT',
        }),
      );
      expect(result.resolvedUnknownCount).toBe(1);
      expect(
        result.discrepancies.find((r) => r.paymentReference === 'PAY-LOST')
          ?.discrepancyType,
      ).toBe(DiscrepancyType.MISSING_IN_FILE);
    });

    it('leaves it Unknown while the day is not over: the file may still be incomplete', async () => {
      const today = new Date().toISOString().slice(0, 10);

      const result = await upload(today);

      expect(paymentResultPort.applyBillerResult).not.toHaveBeenCalled();
      expect(result.resolvedUnknownCount).toBe(0);
      expect(
        storedRecords.some((r) => r.paymentReference === 'PAY-LOST'),
      ).toBe(false);
    });
  });

  it('is idempotent when uploading the same valid file twice (0 duplicate rows)', async () => {
    paymentSnapshots = [
      {
        paymentReference: 'PAY-1',
        billAmount: Money.fromDecimalString('100.00'),
        status: 'COMPLETED',
      },
    ];
    const csv = 'payment_reference,amount,status\nPAY-1,100.00,COMPLETED';

    const first = await service.uploadAndReconcile({
      billerId: 'b-1',
      billerCode: 'electroco',
      settlementDate: '2026-12-17',
      csvContent: csv,
    });
    const second = await service.uploadAndReconcile({
      billerId: 'b-1',
      billerCode: 'electroco',
      settlementDate: '2026-12-17',
      csvContent: csv,
    });

    expect(first.insertedCount).toBe(1);
    expect(second.insertedCount).toBe(0);
    expect(second.skippedDuplicates).toBe(1);
    expect(storedRecords).toHaveLength(1);
  });

  it('rejects malformed CSV files or invalid date format before persisting anything', async () => {
    await expect(
      service.uploadAndReconcile({
        billerId: 'b-1',
        billerCode: 'electroco',
        settlementDate: '17-12-2026',
        csvContent: 'payment_reference,amount,status\nPAY-1,10.00,COMPLETED',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.uploadAndReconcile({
        billerId: 'b-1',
        billerCode: 'electroco',
        settlementDate: '2026-12-17',
        csvContent: 'payment_reference,amount,status\nPAY-1,not-a-number,COMPLETED',
      }),
    ).rejects.toThrow(BadRequestException);

    expect(storedRecords).toHaveLength(0);
  });

  it('registers SettlementUploadedObserver with the reconciliation consumer name', async () => {
    const observer = new SettlementUploadedObserver(
      eventBus as unknown as DomainEventBus,
      service,
    );
    observer.onModuleInit();

    expect(eventBus.subscribe).toHaveBeenCalledWith(
      'SettlementUploaded',
      expect.any(Function),
      RECONCILIATION_CONSUMER,
    );

    const handler = eventBus.subscribe.mock.calls[0][1] as (
      evt: unknown,
    ) => Promise<void>;
    await handler({
      type: 'SettlementUploaded',
      billerCode: 'electroco',
      settlementDate: '2026-12-17',
      recordCount: 0,
      occurredAt: new Date().toISOString(),
    });
  });
});
