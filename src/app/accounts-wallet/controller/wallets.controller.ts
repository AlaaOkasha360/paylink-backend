import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';

import {
  LedgerTransactionResponseDto,
  TopUpWalletDto,
  TopUpWalletResponseDto,
  WalletBalanceResponseDto,
} from '../dto/wallet.dto';
import { WalletService } from '../service/wallet.service';

@ApiTags('Wallets')
@Controller('wallets')
export class WalletsController {
  constructor(private readonly walletService: WalletService) {}

  @Get(':accountId/balance')
  @ApiOperation({
    summary: 'Get exact available and held wallet balances computed from the ledger',
  })
  @ApiParam({ name: 'accountId', description: 'Account UUID' })
  @ApiOkResponse({ type: WalletBalanceResponseDto })
  async getBalance(
    @Param('accountId') accountId: string,
  ): Promise<WalletBalanceResponseDto> {
    const balances = await this.walletService.getBalances(accountId);
    return WalletBalanceResponseDto.fromBalances(balances);
  }

  @Get(':accountId/transactions')
  @ApiOperation({
    summary: 'List immutable wallet ledger transaction history for an account',
  })
  @ApiParam({ name: 'accountId', description: 'Account UUID' })
  @ApiOkResponse({ type: [LedgerTransactionResponseDto] })
  async getTransactions(
    @Param('accountId') accountId: string,
  ): Promise<LedgerTransactionResponseDto[]> {
    const entries = await this.walletService.getTransactions(accountId);
    return entries.map((entry) =>
      LedgerTransactionResponseDto.fromEntity(entry),
    );
  }

  @Post(':accountId/top-ups')
  @ApiOperation({
    summary: 'Top up a wallet using a simulated card or confirmed agent cash',
  })
  @ApiParam({ name: 'accountId', description: 'Account UUID' })
  @ApiCreatedResponse({ type: TopUpWalletResponseDto })
  async topUp(
    @Param('accountId') accountId: string,
    @Body() dto: TopUpWalletDto,
  ): Promise<TopUpWalletResponseDto> {
    const result = await this.walletService.topUpWallet(accountId, {
      amount: dto.amount,
      method: dto.method,
      reference: dto.reference,
      actorId: dto.actorId,
      confirmed: dto.confirmed,
    });

    return {
      status: result.status,
      reference: result.reference,
      balances: WalletBalanceResponseDto.fromBalances(result.balances),
    };
  }
}
