import { ValueTransformer } from 'typeorm';
import { Money } from '../utils/money';

/** NUMERIC columns are read and written as Money, never as a floating point number. */
export const moneyTransformer: ValueTransformer = {
  to: (value?: unknown) => (value instanceof Money ? value.toDecimalString() : value),
  from: (value: string | null) => (value === null ? null : Money.fromDecimalString(value)),
};
