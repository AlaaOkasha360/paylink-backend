import { NotFoundException } from '@nestjs/common';

import type { AccountEntity } from '../model/account.entity';
import type { AccountRepository } from '../repository/account.repository';
import { AccountContactService } from './account-contact.service';

describe('AccountContactService', () => {
  let service: AccountContactService;
  let accountRepository: { findById: jest.Mock };

  beforeEach(() => {
    accountRepository = {
      findById: jest.fn(),
    };
    service = new AccountContactService(
      accountRepository as unknown as AccountRepository,
    );
  });

  it('returns phone and locale for an existing account', async () => {
    accountRepository.findById.mockResolvedValue({
      id: 'acc-1',
      phone: '+201001234567',
      locale: 'ar',
    } as AccountEntity);

    const contact = await service.getContact('acc-1');

    expect(contact).toEqual({
      accountId: 'acc-1',
      phone: '+201001234567',
      locale: 'ar',
    });
  });

  it('throws NotFoundException when account does not exist', async () => {
    accountRepository.findById.mockResolvedValue(null);

    await expect(service.getContact('missing-id')).rejects.toThrow(
      NotFoundException,
    );
  });
});
