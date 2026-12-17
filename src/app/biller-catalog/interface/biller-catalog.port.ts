export type CatalogServiceType = 'ELECTRICITY' | 'WATER' | 'MOBILE' | 'INTERNET';

export interface CatalogService {
  billerId: string;
  billerCode: string;
  serviceId: string;
  serviceType: CatalogServiceType;
  /** False when the biller or the service is disabled. */
  enabled: boolean;
}

export interface BillerCatalogPort {
  /** The service of a biller by the code of the biller, or null when it does not exist. */
  findService(billerCode: string, serviceType: CatalogServiceType): Promise<CatalogService | null>;
}
