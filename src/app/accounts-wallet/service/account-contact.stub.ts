import { Injectable } from '@nestjs/common';

import type {
  AccountContact,
  AccountContactPort,
} from '../interface/account-contact.port';

/**
 * TEMPORARY placeholder until Member 1 implements the real contact lookup
 * on the accounts table. Throwing makes Notifications store the message as
 * UNDELIVERED instead of crashing the app at startup.
 */
@Injectable()
export class AccountContactStub implements AccountContactPort {
  getContact(accountId: string): Promise<AccountContact> {
    return Promise.reject(
      new Error(
        `AccountContactPort is not implemented yet (account ${accountId})`,
      ),
    );
  }
}
