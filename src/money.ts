import type { Ratio } from './ratio.js';
import { RATIO_DENOMINATOR } from './ratio.js';

const SCALE = 18n;
const SCALE_FACTOR = 10n ** SCALE;

declare const MoneyBrand: unique symbol;

export type Money = bigint & { readonly [MoneyBrand]: true };

function brand(raw: bigint): Money {
  return raw as Money;
}

function parseDecimalToRaw(value: string): bigint {
  const trimmed = value.trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid decimal string for Money: "${value}"`);
  }
  const sign = match[1]!;
  const integerPart = match[2]!;
  const fractionalPart = match[3] ?? '';
  const paddedFraction = (fractionalPart + '0'.repeat(Number(SCALE))).slice(0, Number(SCALE));
  const raw = BigInt(integerPart) * SCALE_FACTOR + BigInt(paddedFraction || '0');
  return sign === '-' ? -raw : raw;
}

export const Money = {
  zero: brand(0n),

  fromDecimal(value: string): Money {
    return brand(parseDecimalToRaw(value));
  },

  fromInt(value: number | bigint): Money {
    return brand(BigInt(value) * SCALE_FACTOR);
  },

  add(a: Money, b: Money): Money {
    return brand(a + b);
  },

  subtract(a: Money, b: Money): Money {
    return brand(a - b);
  },

  multiply(a: Money, b: Money): Money {
    return brand((a * b) / SCALE_FACTOR);
  },

  multiplyByRatio(amount: Money, ratio: Ratio): Money {
    return brand((amount * ratio) / RATIO_DENOMINATOR);
  },

  compare(a: Money, b: Money): -1 | 0 | 1 {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  },

  lt: (a: Money, b: Money): boolean => a < b,
  lte: (a: Money, b: Money): boolean => a <= b,
  gt: (a: Money, b: Money): boolean => a > b,
  gte: (a: Money, b: Money): boolean => a >= b,
  eq: (a: Money, b: Money): boolean => a === b,
  isNegative: (a: Money): boolean => a < 0n,

  toDecimalString(value: Money): string {
    const negative = value < 0n;
    const abs = negative ? -value : value;
    const integerPart = abs / SCALE_FACTOR;
    const fractionalDigits = (abs % SCALE_FACTOR).toString().padStart(Number(SCALE), '0');
    const fractionalPart = fractionalDigits.replace(/0+$/, '');
    const sign = negative ? '-' : '';
    return fractionalPart ? `${sign}${integerPart}.${fractionalPart}` : `${sign}${integerPart}`;
  },
};
