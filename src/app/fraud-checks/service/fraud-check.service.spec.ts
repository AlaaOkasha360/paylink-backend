import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { loadPayLinkConfig } from '../../../lib/config/app.config';
import { Money } from '../../../lib/utils/money';
import type { AuditPort } from '../../audit/interface/audit.port';
import type { FraudCheckRequest, FraudRejectionReason } from '../interface/fraud-checks.port';
import { FraudCheckService } from './fraud-check.service';

const money = (value: string) => Money.fromDecimalString(value);

interface Case {
  status?: 'ACTIVE' | 'BLOCKED';
  level?: 'BASIC' | 'VERIFIED';
  bill?: string;
  total?: string;
  spentToday?: string;
  paymentsInWindow?: number;
  velocityBlockedAt?: Date;
}

function request(c: Case = {}): FraudCheckRequest {
  return {
    account: {
      accountId: 'acc-1',
      verificationLevel: c.level ?? 'BASIC',
      status: c.status ?? 'ACTIVE',
    },
    billAmount: money(c.bill ?? '100.00'),
    totalAmount: money(c.total ?? c.bill ?? '100.00'),
    activity: {
      spentToday: money(c.spentToday ?? '0.00'),
      paymentsInWindow: c.paymentsInWindow ?? 0,
      velocityBlockedAt: c.velocityBlockedAt ?? null,
    },
  };
}

describe('FraudCheckService', () => {
  const config = { getOrThrow: () => loadPayLinkConfig().limits } as unknown as ConfigService;
  const service = new FraudCheckService(config);

  async function expectReason(c: Case, reason: FraudRejectionReason | null) {
    await expect(service.evaluate(request(c))).resolves.toEqual(
      reason ? { allowed: false, reason } : { allowed: true },
    );
  }

  it('allows an ordinary payment', () => expectReason({}, null));

  it('rejects a blocked account', () => expectReason({ status: 'BLOCKED' }, 'ACCOUNT_BLOCKED'));

  describe('single payment limits, checked on the bill amount', () => {
    it.each<[string, FraudRejectionReason | null]>([
      ['4.99', 'SINGLE_PAYMENT_BELOW_MINIMUM'],
      ['5.00', null],
      ['10000.00', null],
      ['10000.01', 'SINGLE_PAYMENT_ABOVE_MAXIMUM'],
    ])('%s gives %s', (bill, reason) => expectReason({ bill, level: 'VERIFIED' }, reason));
  });

  describe('daily limit, checked on the total with the fee', () => {
    it.each<['BASIC' | 'VERIFIED', string, FraudRejectionReason | null]>([
      ['BASIC', '4897.50', null],
      ['BASIC', '4897.51', 'DAILY_LIMIT_EXCEEDED'],
      ['VERIFIED', '29897.50', null],
      ['VERIFIED', '29897.51', 'DAILY_LIMIT_EXCEEDED'],
    ])('%s account that spent %s, paying 102.50', (level, spentToday, reason) =>
      expectReason({ level, spentToday, bill: '100.00', total: '102.50' }, reason),
    );
  });

  it('tells the caller which periods to read the activity for', () => {
    const window = service.activityWindow(new Date('2026-12-15T10:00:00Z'));

    expect(window).toEqual({
      dayStart: new Date('2026-12-14T22:00:00Z'),
      windowStart: new Date('2026-12-15T09:59:00Z'),
      blockStart: new Date('2026-12-15T09:50:00Z'),
    });
  });

  describe('velocity', () => {
    it('allows the 5th payment in the window', () => expectReason({ paymentsInWindow: 4 }, null));

    it('rejects the 6th and so starts the block', () =>
      expectReason({ paymentsInWindow: 5 }, 'VELOCITY_EXCEEDED'));

    it('rejects during the block without starting a new one', () =>
      expectReason({ velocityBlockedAt: new Date(), paymentsInWindow: 9 }, 'VELOCITY_BLOCKED'));
  });

  describe('rule order', () => {
    it('reports the blocked account before any limit', () =>
      expectReason({ status: 'BLOCKED', bill: '1.00', paymentsInWindow: 9 }, 'ACCOUNT_BLOCKED'));

    it('reports the single limit before the daily limit', () =>
      expectReason({ bill: '20000.00' }, 'SINGLE_PAYMENT_ABOVE_MAXIMUM'));

    it('reports the daily limit before velocity', () =>
      expectReason({ spentToday: '5000.00', paymentsInWindow: 9 }, 'DAILY_LIMIT_EXCEEDED'));
  });

  describe('runtime limit updates (FR-24)', () => {
    it('returns current limits, updates them without redeploying, rebuilds the chain, and writes an audit record', async () => {
      const record = jest.fn().mockResolvedValue(undefined);
      const audit: AuditPort = { record };
      const dynamicService = new FraudCheckService(config, audit);

      expect(dynamicService.getLimits().basicDailyLimitEgp).toBe('5000.00');

      const updated = await dynamicService.updateLimits({
        basicDailyLimitEgp: '7500.00',
        maxSinglePaymentEgp: '15000.00',
        velocityMaxPayments: 8,
        actorId: 'admin-2',
        reason: 'Seasonal limit increase',
      });

      expect(updated.basicDailyLimitEgp).toBe('7500.00');
      expect(updated.maxSinglePaymentEgp).toBe('15000.00');
      expect(updated.velocityMaxPayments).toBe(8);
      await expect(
        dynamicService.evaluate(request({ level: 'BASIC', spentToday: '6000.00', total: '100.00' })),
      ).resolves.toEqual({ allowed: true });
      await expect(
        dynamicService.evaluate(request({ paymentsInWindow: 7 })),
      ).resolves.toEqual({ allowed: true });
      await expect(
        dynamicService.evaluate(request({ paymentsInWindow: 8 })),
      ).resolves.toEqual({ allowed: false, reason: 'VELOCITY_EXCEEDED' });

      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: 'admin-2',
          actorType: 'ADMIN',
          action: 'UPDATE_LIMITS_CONFIG',
          entityType: 'LIMITS_CONFIGURATION',
          entityId: 'GLOBAL',
          reason: 'Seasonal limit increase',
        }),
      );
    });

    it('rejects invalid limit updates without altering active limits', async () => {
      const dynamicService = new FraudCheckService(config);

      await expect(
        dynamicService.updateLimits({ basicDailyLimitEgp: '6000.00', actorId: 'admin', reason: ' ' }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        dynamicService.updateLimits({
          minSinglePaymentEgp: '20000.00',
          actorId: 'admin',
          reason: 'min > max',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        dynamicService.updateLimits({
          basicDailyLimitEgp: '40000.00',
          actorId: 'admin',
          reason: 'basic > verified',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        dynamicService.updateLimits({
          minSinglePaymentEgp: '0.00',
          actorId: 'admin',
          reason: 'non-positive',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        dynamicService.updateLimits({
          minSinglePaymentEgp: 'abc',
          actorId: 'admin',
          reason: 'bad decimal',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        dynamicService.updateLimits({
          velocityMaxPayments: 0,
          actorId: 'admin',
          reason: 'bad velocity',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(dynamicService.getLimits().basicDailyLimitEgp).toBe('5000.00');
      expect(dynamicService.getLimits().minSinglePaymentEgp).toBe('5.00');
    });
  });
});
