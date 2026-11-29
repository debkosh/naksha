import { describe, expect, it } from 'vitest';
import { defaults, DefError, Registry, scopeFor, snapshot, validate, type ItemDef } from '../src/index.js';
import { registry } from './helpers.js';

const ctx = { ceilingMm: 3050 };

describe('definitions', () => {
  const R = registry();
  it('pendant.linear inherits supports, bottom and constraints from pendant.base', () => {
    const d = R.get('pendant.linear@1');
    expect(d.chain).toEqual(['pendant.base', 'pendant.linear']);
    expect(d.tags).toEqual(expect.arrayContaining(['pendant', 'linear']));
    expect(Object.keys(d.zones)).toContain('supports');
    expect(d.params.supportGap!.min).toBe(200); // child narrowed the base's range
    expect(d.constraints).toHaveLength(2);
  });
  it('computes derived values in dependency order', () => {
    const d = R.get('fan.ceiling');
    const s = scopeFor(d, defaults(d), ctx);
    expect(s.bladeLen).toBe(500);
    expect(s.bladeZ).toBe(3050 - 300 - 80);
  });
  it('snapshots the fan sweep and keep-out zones', () => {
    const snap = snapshot(R.get('fan.ceiling'), { ...defaults(R.get('fan.ceiling')), sweep: 1050 }, ctx, 'Fan');
    expect(snap.zones.sweep).toEqual({ circle: { r: 525 } });
    expect(snap.zones.keepout).toEqual({ circle: { r: 675 } });
    expect(snap.tags).toContain('fan');
  });
  it('every preset of every placeable definition is valid', () => {
    for (const id of R.ids()) {
      const d = R.get(id);
      if (d.abstract) continue;
      expect(validate(d, defaults(d), ctx), `${id} defaults`).toEqual([]);
      for (const [k, pr] of Object.entries(d.presets)) expect(validate(d, { ...defaults(d), ...pr.params }, ctx), `${id}:${k}`).toEqual([]);
    }
  });
  it('catches out-of-range params and failed constraints', () => {
    const d = R.get('pendant.linear');
    const probs = validate(d, { ...defaults(d), length: 600, supportGap: 550 }, ctx);
    expect(probs.map((p) => p.message)).toContain('Supports must sit at least 80 mm in from each end.');
    expect(validate(d, { ...defaults(d), finish: 'chrome' }, ctx)[0]!.where).toBe('finish');
  });
  it('rejects extends cycles and unknown names', () => {
    const a = { id: 'a', version: 1, name: 'a', category: 'fixture', extends: 'b' } as ItemDef;
    const b = { id: 'b', version: 1, name: 'b', category: 'fixture', extends: 'a' } as ItemDef;
    expect(() => new Registry([a, b]).get('a')).toThrow(DefError);
    const c = { id: 'c', version: 1, name: 'c', category: 'fixture', derived: { x: 'nope * 2' } } as ItemDef;
    expect(() => scopeFor(new Registry([c]).get('c'), {}, ctx)).toThrow(/unknown nope/);
  });
});
