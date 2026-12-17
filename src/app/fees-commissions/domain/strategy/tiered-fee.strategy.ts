import { Money } from '../../../../lib/utils/money';
import { FeeModel } from '../../enum/fee.enum';
import type {
  FeeCalculationRequest,
  FeeStrategy,
} from './fee-strategy.interface';

export class TieredFeeStrategy implements FeeStrategy {
  readonly model = FeeModel.TIERED;

  calculate(request: FeeCalculationRequest): Money {
    const threshold = Money.fromDecimalString(
      request.rule.tierThreshold ?? '0.00',
    );
    const lowFee = Money.fromDecimalString(request.rule.tierLowFee ?? '0.00');
    const highFee = Money.fromDecimalString(request.rule.tierHighFee ?? '0.00');

    if (lowFee.isNegative() || highFee.isNegative()) {
      throw new Error('Tiered fee values cannot be negative');
    }

    return request.amount.lessThanOrEqual(threshold) ? lowFee : highFee;
  }
}
