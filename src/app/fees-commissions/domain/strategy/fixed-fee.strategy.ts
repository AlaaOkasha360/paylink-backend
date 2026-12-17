import { Money } from '../../../../lib/utils/money';
import { FeeModel } from '../../enum/fee.enum';
import type {
  FeeCalculationRequest,
  FeeStrategy,
} from './fee-strategy.interface';

export class FixedFeeStrategy implements FeeStrategy {
  readonly model = FeeModel.FIXED;

  calculate(request: FeeCalculationRequest): Money {
    const fixed = Money.fromDecimalString(request.rule.fixedAmount ?? '0.00');
    if (fixed.isNegative()) {
      throw new Error('Fixed fee cannot be negative');
    }
    return fixed;
  }
}
