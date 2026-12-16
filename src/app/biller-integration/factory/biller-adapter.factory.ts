import { Inject, Injectable, Optional } from '@nestjs/common';
import { DomainError } from '../../../lib/error/domain.error';
import { BillerErrorCode } from '../enum/biller-error-code.enum';
import type {
  BillerAdapter,
  BillerAdapterFactoryPort,
} from '../interface/biller-adapter.port';

export const BILLER_ADAPTER_REGISTRY = Symbol('BILLER_ADAPTER_REGISTRY');

/**
 * Config-driven Factory Pattern for resolving biller adapters by billerCode.
 * Adding a new biller requires ONLY adding a new adapter folder and registering
 * it in configuration — zero changes to this factory or any other module (Hard Case 8).
 */
@Injectable()
export class BillerAdapterFactory implements BillerAdapterFactoryPort {
  private readonly adapters = new Map<string, BillerAdapter>();

  constructor(
    @Optional()
    @Inject(BILLER_ADAPTER_REGISTRY)
    initialAdapters: BillerAdapter[] = [],
  ) {
    for (const adapter of initialAdapters) {
      this.registerAdapter(adapter);
    }
  }

  registerAdapter(adapter: BillerAdapter): void {
    const key = adapter.billerCode.trim().toLowerCase();
    this.adapters.set(key, adapter);
  }

  getAdapter(billerCode: string): BillerAdapter {
    const key = billerCode.trim().toLowerCase();
    const adapter = this.adapters.get(key);
    if (!adapter) {
      throw new DomainError(
        BillerErrorCode.UNKNOWN_BILLER,
        `No biller adapter configured for "${billerCode}"`,
      );
    }
    return adapter;
  }

  listSupportedBillers(): string[] {
    return Array.from(this.adapters.keys()).sort();
  }
}
