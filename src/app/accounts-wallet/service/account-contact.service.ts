import { Injectable, NotFoundException } from '@nestjs/common';

import type {
  AccountContact,
  AccountContactPort,
} from '../interface/account-contact.port';
import { AccountRepository } from '../repository/account.repository';

/**
 * Real database-backed AccountContactPort implementation replacing the
 * temporary AccountContactStub used during Notifications development.
 */
@Injectable()
export class AccountContactService implements AccountContactPort {
  constructor(private readonly accountRepository: AccountRepository) {}

  async getContact(accountId: string): Promise<AccountContact> {
    const account = await this.accountRepository.findById(accountId);
    if (!account) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }

    return {
      accountId: account.id,
      phone: account.phone,
      locale: account.locale,
    };
  }
}
