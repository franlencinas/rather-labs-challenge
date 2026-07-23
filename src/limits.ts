import { Money } from './money.js';
import type { CollateralArrangement, Limits } from './types.js';

export function computeCollateralValue(arrangement: CollateralArrangement): Money {
  return Money.multiply(arrangement.collateralBalance, arrangement.price);
}

export function computeLimits(arrangement: CollateralArrangement): Limits {
  const collateralValue = computeCollateralValue(arrangement);
  return {
    initial: Money.multiplyByRatio(collateralValue, arrangement.ltv.initial),
    maintenance: Money.multiplyByRatio(collateralValue, arrangement.ltv.maintenance),
    liquidation: Money.multiplyByRatio(collateralValue, arrangement.ltv.liquidation),
  };
}
