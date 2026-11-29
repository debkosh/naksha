import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { formatLength, parseLength, UNITS } from '../src/index.js';

describe('units', () => {
  it('parses each unit to whole mm', () => {
    expect(parseLength('872.3', 'cm')).toBe(8723);
    expect(parseLength('3', 'm')).toBe(3000);
    expect(parseLength('12', 'in')).toBe(305);
    expect(parseLength(`4' 2"`, 'ftin')).toBe(1270);
    expect(parseLength('9ft', 'ftin')).toBe(2743);
    expect(parseLength('120 cm', 'mm')).toBe(1200);
    expect(parseLength('91,5', 'cm')).toBe(915);
    expect(parseLength('', 'cm')).toBeNull();
    expect(parseLength('abc', 'cm')).toBeNull();
  });
  it('formats', () => {
    expect(formatLength(8723, 'cm')).toBe('872.3');
    expect(formatLength(3000, 'm')).toBe('3.000');
    expect(formatLength(1270, 'ftin')).toBe('4′ 2″');
    expect(formatLength(-740, 'cm')).toBe('−74');
  });
  it('round-trips mm, cm, m exactly', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 100_000 }), fc.constantFrom('mm', 'cm', 'm' as const), (mm, u) => {
      expect(parseLength(formatLength(mm, u).replace('−', '-'), u)).toBe(mm);
    }));
  });
  it('round-trips in and ft·in to within the display precision', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 100_000 }), (mm) => {
      expect(Math.abs(parseLength(formatLength(mm, 'in'), 'in')! - mm)).toBeLessThanOrEqual(1);
      expect(Math.abs(parseLength(formatLength(mm, 'ftin').replace(/[′″]/g, (c) => (c === '′' ? "'" : '"')).replace('¼', '.25').replace('½', '.5').replace('¾', '.75'), 'ftin')! - mm)).toBeLessThanOrEqual(4);
    }));
    expect(UNITS).toHaveLength(5);
  });
});
