import { Injectable } from '@nestjs/common';

import { BillerStatus } from '../enum/biller-catalog.enum';
import type { BillerCatalogPort, CatalogService, CatalogServiceType } from '../interface/biller-catalog.port';
import { BillerServiceRepository } from '../repository/biller-service.repository';
import { BillerRepository } from '../repository/biller.repository';

/** The BillerCatalogPort used by Payment Processing. Billers are stored with a lower case code. */
@Injectable()
export class BillerCatalogPortService implements BillerCatalogPort {
  constructor(
    private readonly billers: BillerRepository,
    private readonly services: BillerServiceRepository,
  ) {}

  async findService(billerCode: string, serviceType: CatalogServiceType): Promise<CatalogService | null> {
    const biller = await this.billers.findByCode(billerCode.trim().toLowerCase());
    if (!biller) return null;

    const services = await this.services.findByBillerId(biller.id, true);
    const service = services.find((candidate) => candidate.serviceType === serviceType);
    if (!service) return null;

    return {
      billerId: biller.id,
      billerCode: biller.code,
      serviceId: service.id,
      serviceType,
      enabled: biller.isEnabled && biller.status === BillerStatus.ACTIVE && service.isEnabled,
    };
  }
}
