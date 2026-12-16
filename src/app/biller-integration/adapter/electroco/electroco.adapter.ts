import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PayLinkConfig } from '../../../../lib/config/app.config';
import { Money } from '../../../../lib/utils/money';
import { HTTP_CLIENT_PORT } from '../../../../pkg/http-client/http-client.port';
import type { HttpClientPort } from '../../../../pkg/http-client/http-client.port';
import type {
  BillerAdapter,
  BillerPaymentResult,
  BillerQueryResult,
  BillInquiryInput,
  BillInquiryResult,
} from '../../interface/biller-adapter.port';
import { BillerResilienceService } from '../../service/resilience.service';
import { ElectroCoV1Adapter } from './v1/electroco-v1.adapter';

/**
 * ElectroCo Adapter entry point.
 * Delegates to the configured ElectroCo API version inside adapter/electroco/
 * so upgrading to ElectroCo API v2 touches ONLY files inside this directory.
 */
@Injectable()
export class ElectroCoAdapter implements BillerAdapter {
  public readonly billerCode = 'electroco';
  private readonly delegate: BillerAdapter;

  constructor(
    configService: ConfigService,
    @Inject(HTTP_CLIENT_PORT) httpClient: HttpClientPort,
    resilience: BillerResilienceService,
  ) {
    const billers = configService.get<PayLinkConfig['billers']>('billers');
    const baseUrl = billers?.electrocoUrl ?? 'http://electroco:4001';
    this.delegate = new ElectroCoV1Adapter(baseUrl, httpClient, resilience);
  }

  inquire(input: BillInquiryInput): Promise<BillInquiryResult> {
    return this.delegate.inquire(input);
  }

  pay(
    paymentReference: string,
    input: BillInquiryInput,
    billAmount: Money,
  ): Promise<BillerPaymentResult> {
    return this.delegate.pay(paymentReference, input, billAmount);
  }

  queryStatus(paymentReference: string): Promise<BillerQueryResult> {
    return this.delegate.queryStatus(paymentReference);
  }
}
