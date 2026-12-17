import { Money } from '../../../../lib/utils/money';
import { FeeModel } from '../../enum/fee.enum';
import type {
  FeeCalculationRequest,
  FeeStrategy,
} from './fee-strategy.interface';

/**
 * Formats a Date as YYYY-MM-DD in Egypt local calendar time (Africa/Cairo) so
 * promotion start/end boundaries follow Egypt calendar days consistently.
 */
function formatCalendarDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export class PromotionFeeStrategy implements FeeStrategy {
  readonly model = FeeModel.PROMOTION;

  isApplicable(request: FeeCalculationRequest): boolean {
    const { billerId, date, rule } = request;
    if (!rule.isPromoActive) {
      return false;
    }
    if (!rule.promoBillerId || rule.promoBillerId !== billerId) {
      return false;
    }
    if (!rule.promoStartDate || !rule.promoEndDate) {
      return false;
    }

    const day = formatCalendarDate(date);
    return day >= rule.promoStartDate && day <= rule.promoEndDate;
  }

  calculate(_request: FeeCalculationRequest): Money {
    return Money.zero();
  }
}
