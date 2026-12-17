import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';

import {
  AccountResponseDto,
  RegisterAccountDto,
  VerifyAccountDto,
} from '../dto/account.dto';
import { AccountsService } from '../service/accounts.service';

@ApiTags('Accounts')
@Controller('accounts')
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Post()
  @ApiOperation({
    summary: 'Register a customer or agent account with BASIC verification and EGP wallet',
  })
  @ApiCreatedResponse({ type: AccountResponseDto })
  async register(
    @Body() dto: RegisterAccountDto,
  ): Promise<AccountResponseDto> {
    const { account, wallet } = await this.accountsService.registerAccount({
      fullName: dto.fullName,
      email: dto.email,
      phone: dto.phone,
      locale: dto.locale,
      accountType: dto.accountType,
    });

    return AccountResponseDto.fromEntity(account, wallet.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Retrieve account details and verification level' })
  @ApiParam({ name: 'id', description: 'Account UUID' })
  @ApiOkResponse({ type: AccountResponseDto })
  async getById(@Param('id') id: string): Promise<AccountResponseDto> {
    const account = await this.accountsService.getAccountById(id);
    return AccountResponseDto.fromEntity(account);
  }

  @Patch(':id/verify')
  @ApiOperation({
    summary: 'Upgrade a customer account to VERIFIED (raises daily limit to 30,000 EGP)',
  })
  @ApiParam({ name: 'id', description: 'Account UUID' })
  @ApiOkResponse({ type: AccountResponseDto })
  async verify(
    @Param('id') id: string,
    @Body() dto: VerifyAccountDto,
  ): Promise<AccountResponseDto> {
    const updated = await this.accountsService.verifyAccount(id, {
      approved: Boolean(dto.approved),
      actorId: dto.actorId ?? 'ADMIN',
      reason: dto.reason ?? 'Account verification review',
    });

    return AccountResponseDto.fromEntity(updated);
  }
}
