import type { Money } from './money.js';
import type { Ratio } from './ratio.js';

export type Status =
  | 'GOOD_STANDING'
  | 'NEAR_MARGIN'
  | 'INITIAL_MARGIN_CALL'
  | 'MAINTENANCE_MARGIN_CALL'
  | 'LIQUIDATION';

export type LtvThresholds = {
  readonly initial: Ratio;
  readonly maintenance: Ratio;
  readonly liquidation: Ratio;
};

export type CollateralArrangement = {
  readonly collateralBalance: Money;
  readonly requirement: Money;
  readonly price: Money;
  readonly ltv: LtvThresholds;
};

export type Limits = {
  readonly initial: Money;
  readonly maintenance: Money;
  readonly liquidation: Money;
};

export type MarginEvent =
  | { readonly kind: 'link'; readonly history: 'none' }
  | { readonly kind: 'link'; readonly history: 'existing'; readonly previousStatus: Status }
  | { readonly kind: 'recompute'; readonly previousStatus: Status };
