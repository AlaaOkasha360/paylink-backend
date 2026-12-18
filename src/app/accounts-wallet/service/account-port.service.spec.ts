import { AccountStatus } from '../enum/account.enum';
import { AccountEntity } from '../model/account.entity';
import { WalletEntity } from '../model/wallet.entity';
import { AccountPortService } from './account-port.service';

function setup(account: Partial<AccountEntity> | null = {}, wallet: Partial<WalletEntity> | null = { id: 'w1' }) {
  const stored = {
    id: 'a1',
    accountType: 'CUSTOMER',
    verificationLevel: 'BASIC',
    status: 'ACTIVE',
    blockedUntil: null,
    ...account,
  } as AccountEntity;
  const found = account === null ? null : stored;
  const manager = {
    findOneBy: jest.fn(async (entity: unknown) =>
      entity === AccountEntity ? found : entity === WalletEntity ? wallet : null,
    ),
    findOne: jest.fn(async () => found),
    save: jest.fn(async (entity: unknown) => entity),
  };
  const transaction = { run: async (work: () => Promise<unknown>) => work(), manager: () => manager };
  const audit = { record: jest.fn(async () => undefined) };
  const service = new AccountPortService(transaction as never, audit as never);
  return { service, manager, audit, stored };
}

describe('AccountPortService', () => {
  describe('findForPayment', () => {
    it('gives the account with the id of its wallet', async () => {
      const { service } = setup({ verificationLevel: 'VERIFIED' as never });

      await expect(service.findForPayment('a1')).resolves.toEqual({
        accountId: 'a1',
        walletId: 'w1',
        accountType: 'CUSTOMER',
        verificationLevel: 'VERIFIED',
        status: 'ACTIVE',
      });
    });

    it('gives null for an unknown account', async () => {
      const { service } = setup(null);

      await expect(service.findForPayment('a1')).resolves.toBeNull();
    });

    it('gives null for an account without a wallet', async () => {
      const { service } = setup({}, null);

      await expect(service.findForPayment('a1')).resolves.toBeNull();
    });
  });

  describe('block and unblock', () => {
    it('blocks, and writes the change to the audit log in the same transaction', async () => {
      const { service, manager, audit, stored } = setup();

      await service.block('a1', 'support-1', 'Suspected fraud');

      expect(stored.status).toBe(AccountStatus.BLOCKED);
      expect(manager.save).toHaveBeenCalledWith(stored);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: 'support-1',
          actorType: 'SUPPORT',
          action: 'BLOCK_ACCOUNT',
          entityType: 'ACCOUNT',
          entityId: 'a1',
          reason: 'Suspected fraud',
          before: expect.objectContaining({ status: 'ACTIVE' }),
          after: expect.objectContaining({ status: 'BLOCKED' }),
        }),
        manager,
      );
    });

    it('unblocks', async () => {
      const { service, audit, stored } = setup({ status: AccountStatus.BLOCKED });

      await service.unblock('a1', 'support-1', 'Verified by phone');

      expect(stored.status).toBe(AccountStatus.ACTIVE);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'UNBLOCK_ACCOUNT' }),
        expect.anything(),
      );
    });

    it('does nothing when the account already has that status', async () => {
      const { service, manager, audit } = setup({ status: AccountStatus.BLOCKED });

      await service.block('a1', 'support-1', 'again');

      expect(manager.save).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('fails clearly for an unknown account', async () => {
      const { service } = setup(null);

      await expect(service.block('a1', 'support-1', 'x')).rejects.toMatchObject({
        code: 'ACCOUNT_NOT_FOUND',
      });
    });
  });
});
