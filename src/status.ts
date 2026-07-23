import { Money } from './money.js';
import { computeLimits } from './limits.js';
import { assertValidArrangement } from './validation.js';
import type { CollateralArrangement, Limits, MarginEvent, Status } from './types.js';

export function classifyByRequirement(requirement: Money, limits: Limits): Status {
  if (Money.lt(requirement, limits.initial)) return 'GOOD_STANDING';
  if (Money.lt(requirement, limits.maintenance)) return 'NEAR_MARGIN';
  if (Money.lt(requirement, limits.liquidation)) return 'MAINTENANCE_MARGIN_CALL';
  return 'LIQUIDATION';
}

function applyLinkEvent(
  event: Extract<MarginEvent, { kind: 'link' }>,
  initialLimit: Money,
  requirement: Money,
): Status {
  if (
    event.history === 'existing' &&
    (event.previousStatus === 'MAINTENANCE_MARGIN_CALL' || event.previousStatus === 'LIQUIDATION')
  ) {
    return event.previousStatus;
  }
  return Money.gte(requirement, initialLimit) ? 'INITIAL_MARGIN_CALL' : 'GOOD_STANDING';
}

function applyRecomputeEvent(
  event: Extract<MarginEvent, { kind: 'recompute' }>,
  baseStatus: Status,
): Status {
  const previous = event.previousStatus;

  if (
    previous === 'INITIAL_MARGIN_CALL' &&
    (baseStatus === 'MAINTENANCE_MARGIN_CALL' || baseStatus === 'LIQUIDATION')
  ) {
    return 'INITIAL_MARGIN_CALL';
  }

  if (
    (previous === 'MAINTENANCE_MARGIN_CALL' || previous === 'LIQUIDATION') &&
    baseStatus !== 'GOOD_STANDING'
  ) {
    if (previous === 'MAINTENANCE_MARGIN_CALL' && baseStatus === 'LIQUIDATION') {
      return 'LIQUIDATION';
    }
    return previous;
  }

  return baseStatus;
}

export function computeStatus(arrangement: CollateralArrangement, event: MarginEvent): Status {
  assertValidArrangement(arrangement);

  const limits = computeLimits(arrangement);
  const baseStatus = classifyByRequirement(arrangement.requirement, limits);

  if (event.kind === 'link') {
    return applyLinkEvent(event, limits.initial, arrangement.requirement);
  }
  return applyRecomputeEvent(event, baseStatus);
}
