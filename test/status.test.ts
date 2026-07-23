import { describe, expect, it } from 'vitest';
import { Money } from '../src/money.js';
import { Ratio } from '../src/ratio.js';
import { computeStatus, classifyByRequirement } from '../src/status.js';
import { computeLimits } from '../src/limits.js';
import type { CollateralArrangement, Status } from '../src/types.js';

type ArrangementInput = {
  collateral: number;
  price: string;
  requirement: string;
  initialPct: number;
  maintenancePct: number;
  liquidationPct: number;
};

function makeArrangement(input: ArrangementInput): CollateralArrangement {
  return {
    collateralBalance: Money.fromInt(input.collateral),
    price: Money.fromDecimal(input.price),
    requirement: Money.fromDecimal(input.requirement),
    ltv: {
      initial: Ratio.fromPercent(input.initialPct),
      maintenance: Ratio.fromPercent(input.maintenancePct),
      liquidation: Ratio.fromPercent(input.liquidationPct),
    },
  };
}

const noHistoryLink = { kind: 'link', history: 'none' } as const;

function recompute(previousStatus: Status) {
  return { kind: 'recompute', previousStatus } as const;
}

function existingLink(previousStatus: Status) {
  return { kind: 'link', history: 'existing', previousStatus } as const;
}

describe('worked example from the spec', () => {
  const arrangement = makeArrangement({
    collateral: 2,
    price: '30000',
    requirement: '42000',
    initialPct: 50,
    maintenancePct: 65,
    liquidationPct: 80,
  });

  it('derives the exact limits', () => {
    const limits = computeLimits(arrangement);
    expect(Money.toDecimalString(limits.initial)).toBe('30000');
    expect(Money.toDecimalString(limits.maintenance)).toBe('39000');
    expect(Money.toDecimalString(limits.liquidation)).toBe('48000');
  });

  it('classifies as Maintenance Margin Call on a plain recompute', () => {
    expect(computeStatus(arrangement, recompute('GOOD_STANDING'))).toBe('MAINTENANCE_MARGIN_CALL');
  });

  it('classifies as Initial Margin Call on a link event', () => {
    expect(computeStatus(arrangement, noHistoryLink)).toBe('INITIAL_MARGIN_CALL');
  });
});

describe('base classification (rules 1-4, non-sticky previous status)', () => {
  const base = {
    collateral: 1,
    price: '100',
    initialPct: 50,
    maintenancePct: 65,
    liquidationPct: 80,
  };

  it('rule 1: requirement below Initial limit -> Good Standing', () => {
    const a = makeArrangement({ ...base, requirement: '49.99' });
    expect(computeStatus(a, recompute('GOOD_STANDING'))).toBe('GOOD_STANDING');
  });

  it('rule 2: requirement between Initial and Maintenance limits -> Near Margin', () => {
    const a = makeArrangement({ ...base, requirement: '60' });
    expect(computeStatus(a, recompute('GOOD_STANDING'))).toBe('NEAR_MARGIN');
  });

  it('rule 3: requirement between Maintenance and Liquidation limits -> Maintenance Margin Call', () => {
    const a = makeArrangement({ ...base, requirement: '70' });
    expect(computeStatus(a, recompute('GOOD_STANDING'))).toBe('MAINTENANCE_MARGIN_CALL');
  });

  it('rule 4: requirement at or above Liquidation limit -> Liquidation', () => {
    const a = makeArrangement({ ...base, requirement: '80' });
    expect(computeStatus(a, recompute('GOOD_STANDING'))).toBe('LIQUIDATION');
    const b = makeArrangement({ ...base, requirement: '999' });
    expect(computeStatus(b, recompute('GOOD_STANDING'))).toBe('LIQUIDATION');
  });
});

describe('precedence at shared thresholds (rule: ties resolve to the most severe status)', () => {
  it('all three LTVs equal, requirement exactly on the shared threshold -> Liquidation', () => {
    const a = makeArrangement({
      collateral: 1,
      price: '100',
      requirement: '50',
      initialPct: 50,
      maintenancePct: 50,
      liquidationPct: 50,
    });
    expect(computeStatus(a, recompute('GOOD_STANDING'))).toBe('LIQUIDATION');
  });

  it('initial == maintenance, requirement exactly on that shared threshold -> Maintenance Margin Call', () => {
    const a = makeArrangement({
      collateral: 1,
      price: '100',
      requirement: '50',
      initialPct: 50,
      maintenancePct: 50,
      liquidationPct: 80,
    });
    expect(computeStatus(a, recompute('GOOD_STANDING'))).toBe('MAINTENANCE_MARGIN_CALL');
  });

  it('maintenance == liquidation, requirement exactly on that shared threshold -> Liquidation', () => {
    const a = makeArrangement({
      collateral: 1,
      price: '100',
      requirement: '65',
      initialPct: 50,
      maintenancePct: 65,
      liquidationPct: 65,
    });
    expect(computeStatus(a, recompute('GOOD_STANDING'))).toBe('LIQUIDATION');
  });

  it('classifyByRequirement exposes the same tie behaviour directly', () => {
    const limits = { initial: Money.fromInt(50), maintenance: Money.fromInt(50), liquidation: Money.fromInt(50) };
    expect(classifyByRequirement(Money.fromInt(50), limits)).toBe('LIQUIDATION');
    expect(classifyByRequirement(Money.fromInt(49), limits)).toBe('GOOD_STANDING');
  });
});

describe('link event (rule 5)', () => {
  const base = {
    collateral: 1,
    price: '100',
    initialPct: 50,
    maintenancePct: 65,
    liquidationPct: 80,
  };

  it('requirement below Initial limit -> Good Standing', () => {
    const a = makeArrangement({ ...base, requirement: '49' });
    expect(computeStatus(a, noHistoryLink)).toBe('GOOD_STANDING');
  });

  it('requirement at Initial limit -> Initial Margin Call', () => {
    const a = makeArrangement({ ...base, requirement: '50' });
    expect(computeStatus(a, noHistoryLink)).toBe('INITIAL_MARGIN_CALL');
  });

  it('requirement deep in Liquidation territory still only yields Initial Margin Call', () => {
    const a = makeArrangement({ ...base, requirement: '1000' });
    expect(computeStatus(a, noHistoryLink)).toBe('INITIAL_MARGIN_CALL');
  });

  it('does not overwrite an existing Maintenance Margin Call', () => {
    const a = makeArrangement({ ...base, requirement: '70' });
    expect(computeStatus(a, existingLink('MAINTENANCE_MARGIN_CALL'))).toBe('MAINTENANCE_MARGIN_CALL');
  });

  it('does not overwrite an existing Liquidation, even if requirement now looks like Good Standing', () => {
    const a = makeArrangement({ ...base, requirement: '10' });
    expect(computeStatus(a, existingLink('LIQUIDATION'))).toBe('LIQUIDATION');
  });

  it('an existing Good Standing / Near Margin / Initial Margin Call is recomputed normally by the link', () => {
    const a = makeArrangement({ ...base, requirement: '70' });
    expect(computeStatus(a, existingLink('GOOD_STANDING'))).toBe('INITIAL_MARGIN_CALL');
    expect(computeStatus(a, existingLink('NEAR_MARGIN'))).toBe('INITIAL_MARGIN_CALL');
    expect(computeStatus(a, existingLink('INITIAL_MARGIN_CALL'))).toBe('INITIAL_MARGIN_CALL');
  });
});

describe('sticky rules on recompute (rules 6, 7, 8)', () => {
  const base = {
    collateral: 1,
    price: '100',
    initialPct: 50,
    maintenancePct: 65,
    liquidationPct: 80,
  };

  it('rule 6: Initial Margin Call is not promoted to Maintenance even if requirement enters that zone', () => {
    const a = makeArrangement({ ...base, requirement: '70' });
    expect(computeStatus(a, recompute('INITIAL_MARGIN_CALL'))).toBe('INITIAL_MARGIN_CALL');
  });

  it('rule 6: Initial Margin Call is not promoted to Liquidation even if requirement enters that zone', () => {
    const a = makeArrangement({ ...base, requirement: '90' });
    expect(computeStatus(a, recompute('INITIAL_MARGIN_CALL'))).toBe('INITIAL_MARGIN_CALL');
  });

  it('Initial Margin Call is free to fall back to Near Margin or Good Standing (only upward movement is capped)', () => {
    const nearMargin = makeArrangement({ ...base, requirement: '60' });
    expect(computeStatus(nearMargin, recompute('INITIAL_MARGIN_CALL'))).toBe('NEAR_MARGIN');
    const goodStanding = makeArrangement({ ...base, requirement: '10' });
    expect(computeStatus(goodStanding, recompute('INITIAL_MARGIN_CALL'))).toBe('GOOD_STANDING');
  });

  it('rule 7: Maintenance Margin Call does not fall back to Good Standing when requirement only drops to Near Margin', () => {
    const a = makeArrangement({ ...base, requirement: '60' });
    expect(computeStatus(a, recompute('MAINTENANCE_MARGIN_CALL'))).toBe('MAINTENANCE_MARGIN_CALL');
  });

  it('rule 7: Liquidation does not fall back to Good Standing when requirement only drops to Near Margin', () => {
    const a = makeArrangement({ ...base, requirement: '60' });
    expect(computeStatus(a, recompute('LIQUIDATION'))).toBe('LIQUIDATION');
  });

  it('rule 7: Maintenance Margin Call returns to Good Standing once requirement drops below the Initial limit', () => {
    const a = makeArrangement({ ...base, requirement: '49' });
    expect(computeStatus(a, recompute('MAINTENANCE_MARGIN_CALL'))).toBe('GOOD_STANDING');
  });

  it('rule 7: Liquidation returns to Good Standing once requirement drops below the Initial limit', () => {
    const a = makeArrangement({ ...base, requirement: '49' });
    expect(computeStatus(a, recompute('LIQUIDATION'))).toBe('GOOD_STANDING');
  });

  it('rule 8: Maintenance Margin Call is promoted to Liquidation when requirement enters that zone', () => {
    const a = makeArrangement({ ...base, requirement: '90' });
    expect(computeStatus(a, recompute('MAINTENANCE_MARGIN_CALL'))).toBe('LIQUIDATION');
  });

  it('a recompute from Good Standing / Near Margin is not sticky and reclassifies normally', () => {
    const a = makeArrangement({ ...base, requirement: '90' });
    expect(computeStatus(a, recompute('GOOD_STANDING'))).toBe('LIQUIDATION');
    expect(computeStatus(a, recompute('NEAR_MARGIN'))).toBe('LIQUIDATION');
  });
});

describe('edge cases', () => {
  it('zero collateral balance with a positive requirement is treated as Liquidation (nothing secures the loan)', () => {
    const a: CollateralArrangement = {
      collateralBalance: Money.zero,
      price: Money.fromDecimal('100'),
      requirement: Money.fromDecimal('1'),
      ltv: {
        initial: Ratio.fromPercent(50),
        maintenance: Ratio.fromPercent(65),
        liquidation: Ratio.fromPercent(80),
      },
    };
    expect(computeStatus(a, recompute('GOOD_STANDING'))).toBe('LIQUIDATION');
  });

  it('zero collateral balance and zero requirement also resolves to Liquidation via the tie-precedence cascade', () => {
    const a: CollateralArrangement = {
      collateralBalance: Money.zero,
      price: Money.fromDecimal('100'),
      requirement: Money.zero,
      ltv: {
        initial: Ratio.fromPercent(50),
        maintenance: Ratio.fromPercent(65),
        liquidation: Ratio.fromPercent(80),
      },
    };
    expect(computeStatus(a, recompute('GOOD_STANDING'))).toBe('LIQUIDATION');
  });

  it('zero requirement with real collateral is Good Standing', () => {
    const a = makeArrangement({
      collateral: 1,
      price: '100',
      requirement: '0',
      initialPct: 50,
      maintenancePct: 65,
      liquidationPct: 80,
    });
    expect(computeStatus(a, recompute('GOOD_STANDING'))).toBe('GOOD_STANDING');
  });

  it('rejects a negative requirement', () => {
    const a = makeArrangement({
      collateral: 1,
      price: '100',
      requirement: '-1',
      initialPct: 50,
      maintenancePct: 65,
      liquidationPct: 80,
    });
    expect(() => computeStatus(a, recompute('GOOD_STANDING'))).toThrow();
  });

  it('rejects a negative collateral balance', () => {
    const a: CollateralArrangement = {
      collateralBalance: Money.fromInt(-1),
      price: Money.fromDecimal('100'),
      requirement: Money.fromDecimal('10'),
      ltv: {
        initial: Ratio.fromPercent(50),
        maintenance: Ratio.fromPercent(65),
        liquidation: Ratio.fromPercent(80),
      },
    };
    expect(() => computeStatus(a, recompute('GOOD_STANDING'))).toThrow();
  });

  it('rejects a zero or negative price', () => {
    const a = makeArrangement({
      collateral: 1,
      price: '0',
      requirement: '10',
      initialPct: 50,
      maintenancePct: 65,
      liquidationPct: 80,
    });
    expect(() => computeStatus(a, recompute('GOOD_STANDING'))).toThrow();
  });

  it('rejects LTVs that are not in initial <= maintenance <= liquidation order', () => {
    const a = makeArrangement({
      collateral: 1,
      price: '100',
      requirement: '10',
      initialPct: 65,
      maintenancePct: 50,
      liquidationPct: 80,
    });
    expect(() => computeStatus(a, recompute('GOOD_STANDING'))).toThrow();
  });
});
