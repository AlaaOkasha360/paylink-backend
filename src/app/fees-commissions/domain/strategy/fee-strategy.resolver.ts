import type { Money } from '../../../../lib/utils/money';
import type { FeeModel } from '../../enum/fee.enum';
import type {
  FeeCalculationRequest,
  FeeStrategy,
} from './fee-strategy.interface';
import { FixedFeeStrategy } from './fixed-fee.strategy';
import { PercentageFeeStrategy } from './percentage-fee.strategy';
import { PromotionFeeStrategy } from './promotion-fee.strategy';
import { TieredFeeStrategy } from './tiered-fee.strategy';

export class FeeStrategyResolver {
  private readonly strategies = new Map<FeeModel, FeeStrategy>();
  private readonly promotionStrategy: PromotionFeeStrategy;

  constructor(
    strategies: ReadonlyArray<FeeStrategy> = [
      new FixedFeeStrategy(),
      new PercentageFeeStrategy(),
      new TieredFeeStrategy(),
    ],
    promotionStrategy: PromotionFeeStrategy = new PromotionFeeStrategy(),
  ) {
    this.promotionStrategy = promotionStrategy;
    this.strategies.set(promotionStrategy.model, promotionStrategy);
    for (const strategy of strategies) {
      this.strategies.set(strategy.model, strategy);
    }
  }

  register(strategy: FeeStrategy): void {
    this.strategies.set(strategy.model, strategy);
  }

  resolve(request: FeeCalculationRequest): FeeStrategy {
    if (this.promotionStrategy.isApplicable(request)) {
      return this.promotionStrategy;
    }

    const strategy = this.strategies.get(request.rule.feeModel);
    if (!strategy) {
      throw new Error(
        `No fee strategy registered for model "${String(request.rule.feeModel)}"`,
      );
    }
    return strategy;
  }

  calculate(request: FeeCalculationRequest): Money {
    return this.resolve(request).calculate(request);
  }
}
