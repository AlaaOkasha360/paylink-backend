import { Module } from '@nestjs/common';
import { DI_TOKENS } from '../../lib/di/tokens';
import { SystemClock } from '../../pkg/clock/clock.port';
import { FetchHttpClient } from '../../pkg/http-client/fetch-http-client';
import { HTTP_CLIENT_PORT } from '../../pkg/http-client/http-client.port';
import { AquaCoAdapter } from './adapter/aquaco/aquaco.adapter';
import { ElectroCoAdapter } from './adapter/electroco/electroco.adapter';
import { TopUpNetAdapter } from './adapter/topupnet/topupnet.adapter';
import { RetrySchedulerService } from './command/retry-scheduler.service';
import { TopUpNetCallbackController } from './controller/topupnet-callback.controller';
import {
  BILLER_ADAPTER_REGISTRY,
  BillerAdapterFactory,
} from './factory/biller-adapter.factory';
import type { BillerAdapter } from './interface/biller-adapter.port';
import { BillerCallbackLogRepository } from './repository/biller-callback-log.repository';
import { BillerResilienceService } from './service/resilience.service';
import { TopUpNetCallbackService } from './service/topupnet-callback.service';

@Module({
  controllers: [TopUpNetCallbackController],
  providers: [
    {
      provide: HTTP_CLIENT_PORT,
      useClass: FetchHttpClient,
    },
    {
      provide: DI_TOKENS.CLOCK_PORT,
      useClass: SystemClock,
    },
    BillerResilienceService,
    BillerCallbackLogRepository,
    ElectroCoAdapter,
    AquaCoAdapter,
    TopUpNetAdapter,
    {
      provide: BILLER_ADAPTER_REGISTRY,
      useFactory: (
        electroco: ElectroCoAdapter,
        aquaco: AquaCoAdapter,
        topupnet: TopUpNetAdapter,
      ): BillerAdapter[] => [electroco, aquaco, topupnet],
      inject: [ElectroCoAdapter, AquaCoAdapter, TopUpNetAdapter],
    },
    BillerAdapterFactory,
    {
      provide: DI_TOKENS.BILLER_ADAPTER_FACTORY,
      useExisting: BillerAdapterFactory,
    },
    TopUpNetCallbackService,
    RetrySchedulerService,
    {
      provide: DI_TOKENS.UNKNOWN_PAYMENT_SCHEDULER,
      useExisting: RetrySchedulerService,
    },
  ],
  exports: [
    DI_TOKENS.BILLER_ADAPTER_FACTORY,
    DI_TOKENS.UNKNOWN_PAYMENT_SCHEDULER,
    BillerAdapterFactory,
    BillerResilienceService,
    BillerCallbackLogRepository,
    TopUpNetCallbackService,
    RetrySchedulerService,
  ],
})
export class BillerIntegrationModule {}
