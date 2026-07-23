import { Money } from './money.js';
import { Ratio } from './ratio.js';
import type { CollateralArrangement } from './types.js';

export function assertValidArrangement(arrangement: CollateralArrangement): void {
  if (Money.isNegative(arrangement.collateralBalance)) {
    throw new Error('collateralBalance cannot be negative');
  }
  if (Money.isNegative(arrangement.requirement)) {
    throw new Error('requirement cannot be negative');
  }
  if (!Money.gt(arrangement.price, Money.zero)) {
    throw new Error('price must be strictly positive');
  }

  const { initial, maintenance, liquidation } = arrangement.ltv;
  if (!Ratio.lte(initial, maintenance) || !Ratio.lte(maintenance, liquidation)) {
    throw new Error('LTV thresholds must satisfy initial <= maintenance <= liquidation');
  }
}
