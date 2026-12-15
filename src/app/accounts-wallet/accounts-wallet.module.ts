import { Module } from '@nestjs/common';

import { DI_TOKENS } from '../../lib/di/tokens';
import { AccountContactStub } from './service/account-contact.stub';

@Module({
  providers: [
    // TEMPORARY: Member 1 replaces AccountContactStub with the real implementation.
    { provide: DI_TOKENS.ACCOUNT_CONTACT_PORT, useClass: AccountContactStub },
  ],
  exports: [DI_TOKENS.ACCOUNT_CONTACT_PORT],
})
export class AccountsWalletModule {}
