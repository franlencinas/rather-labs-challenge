export const RATIO_DENOMINATOR = 10_000n;

declare const RatioBrand: unique symbol;

export type Ratio = bigint & { readonly [RatioBrand]: true };

function brand(raw: bigint): Ratio {
  return raw as Ratio;
}

export const Ratio = {
  zero: brand(0n),

  fromBasisPoints(bp: number | bigint): Ratio {
    const raw = BigInt(bp);
    if (raw < 0n) {
      throw new Error(`Ratio cannot be negative: ${bp} bps`);
    }
    return brand(raw);
  },

  fromPercent(pct: number): Ratio {
    return Ratio.fromBasisPoints(Math.round(pct * 100));
  },

  lte: (a: Ratio, b: Ratio): boolean => a <= b,
  lt: (a: Ratio, b: Ratio): boolean => a < b,
  eq: (a: Ratio, b: Ratio): boolean => a === b,
};
