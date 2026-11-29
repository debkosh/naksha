import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { calc, ExprError, parse } from '../src/index.js';

describe('formula language', () => {
  const s = { sweep: 1200, motorR: 100, 'room.ceiling': 3050 };
  it('does arithmetic with precedence and functions', () => {
    expect(calc('sweep / 2 - motorR', s)).toBe(500);
    expect(calc('-(1 + 2) * 3', s)).toBe(-9);
    expect(calc('max(room.ceiling - 2100, 0)', s)).toBe(950);
    expect(calc('clamp(5, 0, 3)', s)).toBe(3);
    expect(calc(42, s)).toBe(42);
  });
  it('rejects anything outside the language', () => {
    for (const bad of ['constructor', 'sweep.constructor', 'alert(1)', 'a[0]', 'x = 1', '1 +', '"s"', 'max()', '__proto__']) {
      expect(() => calc(bad, s), bad).toThrow(ExprError);
    }
  });
  it('never throws anything but ExprError on random input', () => {
    fc.assert(fc.property(fc.string({ maxLength: 60 }), (src) => {
      try { calc(src, s); } catch (e) { expect(e).toBeInstanceOf(ExprError); }
    }));
  });
  it('caps size and nesting', () => {
    expect(() => parse('('.repeat(100) + '1' + ')'.repeat(100))).toThrow(ExprError);
    expect(() => parse('1+'.repeat(300) + '1')).toThrow(ExprError);
  });
});
