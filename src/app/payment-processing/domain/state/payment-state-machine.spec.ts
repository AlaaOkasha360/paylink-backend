import { PaymentEventType as E, PaymentStatus as S } from '../../enum/payment-status.enum';
import { IllegalTransitionError, nextStatus } from './payment-state-machine';

// Section 2.5 of the brief.
const ALLOWED: Array<[S, E, S]> = [
  [S.INITIATED, E.HOLD_FUNDS, S.FUNDS_HELD],
  [S.INITIATED, E.REJECT, S.REJECTED],
  [S.FUNDS_HELD, E.SEND, S.SENT_TO_BILLER],
  [S.SENT_TO_BILLER, E.CONFIRM, S.COMPLETED],
  [S.SENT_TO_BILLER, E.REFUSE, S.FAILED],
  [S.SENT_TO_BILLER, E.TIMEOUT, S.UNKNOWN],
  [S.UNKNOWN, E.CONFIRM, S.COMPLETED],
  [S.UNKNOWN, E.REFUSE, S.FAILED],
  [S.FAILED, E.RELEASE, S.REFUNDED],
];

const FORBIDDEN = Object.values(S).flatMap((from) =>
  Object.values(E)
    .filter((event) => !ALLOWED.some(([f, e]) => f === from && e === event))
    .map((event): [S, E] => [from, event]),
);

describe('payment state machine', () => {
  it.each(ALLOWED)('%s --%s--> %s', (from, event, to) => {
    expect(nextStatus(from, event)).toBe(to);
  });

  it.each(FORBIDDEN)('from %s rejects %s', (from, event) => {
    expect(() => nextStatus(from, event)).toThrow(IllegalTransitionError);
  });

  it('covers every status and event combination', () => {
    expect(ALLOWED.length + FORBIDDEN.length).toBe(56);
  });
});
