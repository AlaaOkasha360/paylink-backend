import { InMemoryDomainEventBus } from '../../src/lib/event/in-memory-domain-event-bus';
import { Money } from '../../src/lib/utils/money';
import type { AuditPort } from '../../src/app/audit/interface/audit.port';
import type { PaymentResultPort } from '../../src/app/payment-processing/interface/payment-result.port';
import { DiscrepancyType } from '../../src/app/reconciliation/enum/reconciliation.enum';
import type {
  PayLinkPaymentSnapshot,
  ReconciliationPaymentLookupPort,
} from '../../src/app/reconciliation/interface/reconciliation-payment-lookup.port';
import type { SettlementRecordEntity } from '../../src/app/reconciliation/model/settlement-record.entity';
import type {
  SaveSettlementRecordInput,
  SettlementRecordRepository,
} from '../../src/app/reconciliation/repository/settlement-record.repository';
import { ReconciliationService } from '../../src/app/reconciliation/service/reconciliation.service';
import { SettlementUploadedObserver } from '../../src/app/reconciliation/service/settlement-uploaded.observer';

describe('Hard Case 7: Settlement file lists a payment PayLink has as Failed', () => {
  it('flags STATUS_MISMATCH for support review without automatically changing payment status and notifies broker consumer', async () => {
    const stored: SettlementRecordEntity[] = [];
    let seq = 0;

    // PayLink's internal state for PAY-HC7-001 is FAILED
    const internalPayments: PayLinkPaymentSnapshot[] = [
      {
        paymentReference: 'PAY-HC7-001',
        billAmount: Money.fromDecimalString('350.00'),
        status: 'FAILED',
      },
      {
        paymentReference: 'PAY-HC7-002',
        billAmount: Money.fromDecimalString('120.00'),
        status: 'COMPLETED',
      },
    ];

    const settlementRepo = {
      saveIdempotent: async (
        records: ReadonlyArray<SaveSettlementRecordInput>,
      ) => {
        const inserted: SettlementRecordEntity[] = records.map((r) => {
          seq += 1;
          const entity: SettlementRecordEntity = {
            id: `set-${seq}`,
            ...r,
            processedAt: new Date('2026-12-17T02:00:00Z'),
          };
          stored.push(entity);
          return entity;
        });
        return { inserted, skippedDuplicates: 0 };
      },
      findByDate: async (date: string) =>
        stored.filter((r) => r.settlementDate === date),
    } as unknown as SettlementRecordRepository;

    const paymentLookup: ReconciliationPaymentLookupPort = {
      findPaymentsForBillerDate: async () => internalPayments,
    };

    const auditPort: AuditPort = {
      record: jest.fn().mockResolvedValue(undefined),
    };

    const paymentResultPort: PaymentResultPort = {
      applyBillerResult: jest.fn().mockResolvedValue('APPLIED'),
    };

    const eventBus = new InMemoryDomainEventBus();
    const service = new ReconciliationService(
      settlementRepo,
      paymentLookup,
      auditPort,
      eventBus,
      paymentResultPort,
    );
    const handleEventSpy = jest.spyOn(service, 'handleSettlementUploaded');

    const observer = new SettlementUploadedObserver(eventBus, service);
    observer.onModuleInit();

    const csv = [
      'payment_reference,amount,status',
      'PAY-HC7-001,350.00,COMPLETED',
      'PAY-HC7-002,120.00,COMPLETED',
    ].join('\n');

    const uploadResult = await service.uploadAndReconcile({
      billerId: 'biller-electroco',
      billerCode: 'electroco',
      settlementDate: '2026-12-17',
      csvContent: csv,
      actorId: 'support-1',
    });

    // Wait one tick for async event-bus observer delivery
    await new Promise((resolve) => setImmediate(resolve));

    // 1. Discrepancy is flagged as STATUS_MISMATCH for support review
    expect(uploadResult.discrepancies).toHaveLength(1);
    expect(uploadResult.discrepancies[0].paymentReference).toBe('PAY-HC7-001');
    expect(uploadResult.discrepancies[0].discrepancyType).toBe(
      DiscrepancyType.STATUS_MISMATCH,
    );

    const report = await service.getDifferenceReport('2026-12-17');
    expect(report.discrepancyCount).toBe(1);
    expect(report.byDiscrepancyType[DiscrepancyType.STATUS_MISMATCH]).toBe(1);

    // 2. PayLink's FAILED payment status is NEVER changed automatically
    expect(paymentResultPort.applyBillerResult).not.toHaveBeenCalled();
    expect(internalPayments[0].status).toBe('FAILED');

    // 3. Broker/event-bus consumer received SettlementUploaded
    expect(handleEventSpy).toHaveBeenCalledTimes(1);
    expect(handleEventSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'SettlementUploaded',
        billerCode: 'electroco',
        settlementDate: '2026-12-17',
      }),
    );
  });
});
