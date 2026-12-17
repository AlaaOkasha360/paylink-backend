import { Money } from '../../../../lib/utils/money';
import { FeeModel } from '../../enum/fee.enum';
import type {
  FeeCalculationRequest,
  FeeStrategy,
} from './fee-strategy.interface';

export class PercentageFeeStrategy implements FeeStrategy {
  readonly model = FeeModel.PERCENTAGE;

  calculate(request: FeeCalculationRequest): Money {
    const rate = request.rule.percentageRate ?? '0';
    const minimum = Money.fromDecimalString(request.rule.minimumFee ?? '0.00');
    if (minimum.isNegative()) {
      throw new Error('Minimum fee cannot be negative');
    }

    const computed = request.amount.multiplyRateHalfUp(rate);
    return Money.max(computed, minimum);
  }
}
