import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { keyBetween, keysFor, uuidv7 } from '../src/index.js';

describe('ids', () => {
  it('uuidv7 has version 7 and sorts by time', () => {
    const a = uuidv7(1_700_000_000_000), b = uuidv7(1_700_000_000_001);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });
  it('keysFor is strictly increasing', () => {
    const k = keysFor(50);
    for (let i = 1; i < k.length; i++) expect(k[i - 1]! < k[i]!).toBe(true);
  });
  it('keyBetween always lands strictly between, under random inserts', () => {
    fc.assert(fc.property(fc.array(fc.nat(), { minLength: 1, maxLength: 200 }), (picks) => {
      const keys: string[] = [];
      for (const p of picks) {
        const i = p % (keys.length + 1);
        const k = keyBetween(keys[i - 1], keys[i]);
        if (keys[i - 1] !== undefined) expect(keys[i - 1]! < k).toBe(true);
        if (keys[i] !== undefined) expect(k < keys[i]!).toBe(true);
        keys.splice(i, 0, k);
      }
    }));
  });
});
