import { describe, expect, it } from 'vitest';
import { Money } from '../src/money.js';
import { Ratio } from '../src/ratio.js';

describe('Money', () => {
  it('parses and re-renders decimal strings exactly', () => {
    expect(Money.toDecimalString(Money.fromDecimal('60000.00'))).toBe('60000');
    expect(Money.toDecimalString(Money.fromDecimal('0.1'))).toBe('0.1');
    expect(Money.toDecimalString(Money.fromDecimal('-42.5'))).toBe('-42.5');
  });

  it('adds without floating-point drift where number arithmetic would fail', () => {
    const sum = Money.add(Money.fromDecimal('0.1'), Money.fromDecimal('0.2'));
    expect(Money.toDecimalString(sum)).toBe('0.3');
    expect(Money.eq(sum, Money.fromDecimal('0.3'))).toBe(true);
  });

  it('multiplies two fixed-point amounts and rescales the result', () => {
    const value = Money.multiply(Money.fromInt(2), Money.fromDecimal('30000'));
    expect(Money.toDecimalString(value)).toBe('60000');
  });

  it('multiplies an amount by a basis-point ratio exactly, with no float round-trip', () => {
    const collateralValue = Money.fromDecimal('30000');
    const oneThird = Ratio.fromBasisPoints(3333);
    const limit = Money.multiplyByRatio(collateralValue, oneThird);
    expect(Money.toDecimalString(limit)).toBe('9999');
  });

  it('rounds fractional atomic units down (floor), the conservative direction', () => {
    const amount = Money.fromDecimal('1');
    const ratio = Ratio.fromBasisPoints(1);
    const result = Money.multiplyByRatio(amount, ratio);
    expect(Money.toDecimalString(result)).toBe('0.0001');
  });

  it('compares amounts correctly, including negatives', () => {
    expect(Money.lt(Money.fromInt(-1), Money.zero)).toBe(true);
    expect(Money.gte(Money.fromInt(5), Money.fromInt(5))).toBe(true);
    expect(Money.isNegative(Money.fromInt(-1))).toBe(true);
    expect(Money.isNegative(Money.zero)).toBe(false);
  });

  it('rejects malformed decimal strings', () => {
    expect(() => Money.fromDecimal('abc')).toThrow();
    expect(() => Money.fromDecimal('1.2.3')).toThrow();
  });
});

describe('Ratio', () => {
  it('constructs equivalent ratios from percent and basis points', () => {
    expect(Ratio.eq(Ratio.fromPercent(50), Ratio.fromBasisPoints(5000))).toBe(true);
    expect(Ratio.eq(Ratio.fromPercent(62.5), Ratio.fromBasisPoints(6250))).toBe(true);
  });

  it('rejects negative ratios', () => {
    expect(() => Ratio.fromBasisPoints(-1)).toThrow();
  });
});
