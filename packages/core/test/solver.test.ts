import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { layout, roomView, solve, targetKey } from '../src/index.js';
import { roomFromPoints, skyline } from './build.js';

const arbRoom = fc
  .integer({ min: 1, max: 5 })
  .chain((k) => fc.tuple(
    fc.array(fc.integer({ min: 300, max: 5000 }), { minLength: k, maxLength: k }),
    fc.array(fc.integer({ min: 300, max: 5000 }), { minLength: k, maxLength: k }),
  ))
  .filter(([, h]) => h.every((v, i) => i === 0 || v !== h[i - 1]))
  .map(([w, h]) => skyline(w, h));

describe('solver: propagate', () => {
  it('fills in one dropped wall per axis exactly, and the outline closes', () => {
    fc.assert(fc.property(arbRoom, fc.nat(), fc.nat(), (pts, a, b) => {
      const { p, room, walls } = roomFromPoints(pts);
      const H = walls.filter((w) => w.dir % 180 === 0), V = walls.filter((w) => w.dir % 180 === 90);
      const drop = new Set([H[a % H.length]!.id, V[b % V.length]!.id]);
      p.measurements = p.measurements.filter((m) => !drop.has((m.target as { id: string }).id));
      const v = roomView(p, room), s = solve(v);
      expect(s.issues).toEqual([]);
      for (const w of walls) {
        const got = s.values.get(w.id)!;
        expect(got.mm).toBe(w.len);
        expect(got.source).toBe(drop.has(w.id) ? 'calculated' : 'entered');
      }
      expect(layout(v, s).gapMm).toBeLessThan(1e-6);
    }));
  });

  it('fills a dropped segment from the wall and the others', () => {
    fc.assert(fc.property(arbRoom, fc.array(fc.integer({ min: 50, max: 900 }), { minLength: 2, maxLength: 6 }), fc.nat(), (pts, cuts, pick) => {
      const { p, room, walls, id } = roomFromPoints(pts);
      const w = walls[0]!;
      const total = cuts.reduce((x, y) => x + y, 0);
      const parts = cuts.map((c) => Math.floor((c / total) * w.len));
      parts[parts.length - 1]! += w.len - parts.reduce((x, y) => x + y, 0);
      const segs = parts.map((len, k) => ({ id: id(), parent: w.id, order: String.fromCharCode(66 + k), kind: 'wall' as const, len }));
      p.segments = segs.map(({ len: _l, ...s }) => s);
      const missing = segs[pick % segs.length]!;
      for (const s of segs) if (s !== missing) p.measurements.push({ id: id(), target: { kind: 'segment', id: s.id }, valueMm: s.len, source: 'entered', at: '2026-11-29T00:00:00Z' });
      const sol = solve(roomView(p, room));
      expect(sol.issues).toEqual([]);
      expect(sol.values.get(missing.id)).toEqual({ mm: missing.len, source: 'calculated' });
    }));
  });

  it('reports a planted error on the right axis and marks the wall', () => {
    fc.assert(fc.property(arbRoom, fc.nat(), fc.integer({ min: 6, max: 2000 }), fc.boolean(), (pts, pick, err, neg) => {
      const { p, room, walls } = roomFromPoints(pts);
      const w = walls[pick % walls.length]!;
      const m = p.measurements.find((x) => x.target.kind === 'wall' && x.target.id === w.id)!;
      m.valueMm += neg ? -Math.min(err, m.valueMm - 1) : err;
      if (Math.abs(m.valueMm - w.len) <= 5) return;
      const s = solve(roomView(p, room));
      const axis = w.dir % 180 === 0 ? 'x' : 'y';
      expect(s.issues.some((i) => i.code === 'closure' && i.axis === axis && Math.abs(i.residualMm) === Math.abs(m.valueMm - w.len))).toBe(true);
      expect(s.bad.has(w.id)).toBe(true);
    }));
  });

  it('stays within tolerance without reporting', () => {
    const { p, room, walls } = roomFromPoints(skyline([3000], [2000]));
    p.measurements.find((m) => (m.target as { id: string }).id === walls[0]!.id)!.valueMm += 4;
    expect(solve(roomView(p, room)).issues).toEqual([]);
  });

  it('newest reading of a target wins', () => {
    const { p, room, walls, id } = roomFromPoints(skyline([3000], [2000]));
    p.measurements.push({ id: id(), target: { kind: 'wall', id: walls[0]!.id }, valueMm: 3100, source: 'entered', at: '2026-11-30T00:00:00Z' });
    const v = roomView(p, room);
    expect(v.readings.get(targetKey({ kind: 'wall', id: walls[0]!.id }))!.valueMm).toBe(3100);
    expect(solve(v).issues[0]).toMatchObject({ code: 'closure', axis: 'x', residualMm: 100 });
  });
});
