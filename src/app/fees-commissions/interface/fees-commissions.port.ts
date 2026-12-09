import { Money } from '../../../lib/utils/money';

export type ServiceType = 'ELECTRICITY' | 'WATER' | 'MOBILE' | 'INTERNET';

export interface FeeCalculatorPort {
  calculateFee(
    billerId: string,
    serviceType: ServiceType,
    amount: Money,
    date: Date,
  ): Promise<Money>;

  calculateCommission(fee: Money): Promise<Money>;
}
