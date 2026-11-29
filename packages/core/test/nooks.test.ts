import { describe, expect, it } from 'vitest';
import { addRoom, addSegment, counterIds, layout, newHome, rectSides, roomView, setIdFactory, setReading, solve, unfoldNooks, type Segment } from '../src/index.js';

setIdFactory(counterIds('n'));

/** A 4000 × 3000 room whose first wall (3000 long) has a 1200-wide, 600-deep nook after 1000 mm. */
function legacy(where: 'middle' | 'start' | 'end') {
  const h = newHome('N');
  const r = addRoom(h, h.levels[0]!.id, 'R', rectSides(4000, 3000), { measured: true });
  const w = roomView(h, r.id).walls[0]!;
  const lens = where === 'middle' ? [1000, 1200, 800] : where === 'start' ? [1200, 1800] : [1800, 1200];
  const kinds = where === 'middle' ? ['wall', 'nook', 'wall'] : where === 'start' ? ['nook', 'wall'] : ['wall', 'nook'];
  kinds.forEach((k, i) => {
    const s = addSegment(h, w.id, 'wall', { lengthMm: lens[i] });
    if (k === 'nook') Object.assign(s as Segment & { depthMm: number }, { kind: 'nook', depthMm: 600, topMm: 2130 });
  });
  return { h, r, w };
}

describe('nooks become outline walls', () => {
  for (const where of ['middle', 'start', 'end'] as const) {
    it(`nook at the ${where}: closes, keeps every reading`, () => {
      const { h, r } = legacy(where);
      expect(unfoldNooks(h)).toBe(1);
      const v = roomView(h, r.id), s = solve(v);
      expect(s.issues).toEqual([]);
      expect(layout(v, s).gapMm).toBe(0);
      expect(h.segments.some((x) => (x.kind as string) === 'nook')).toBe(false);
      expect(v.walls.length).toBe(where === 'middle' ? 8 : 7);
      // the old wall's 3000 is now a run across the walls on that line
      const run = h.measurements.find((m) => m.target.kind === 'run');
      expect(run?.valueMm).toBe(3000);
      // nook width and depth are wall readings
      const vals = h.measurements.filter((m) => m.target.kind === 'wall').map((m) => m.valueMm);
      expect(vals.filter((x) => x === 600)).toHaveLength(2);
      expect(vals).toContain(1200);
    });
  }

  it('a run that disagrees with its walls is reported', () => {
    const { h, r } = legacy('middle');
    unfoldNooks(h);
    const run = h.measurements.find((m) => m.target.kind === 'run')!;
    setReading(h, run.target, 3050, undefined, new Date(Date.parse(run.at) + 3600_000));
    const s = solve(roomView(h, r.id));
    expect(s.issues).toContainEqual(expect.objectContaining({ code: 'run', runMm: 3050, wallsMm: 3000 }));
  });
});

describe('runThrough', () => {
  it('spans a nook, and nothing on a plain rectangle', async () => {
    const { runThrough } = await import('../src/index.js');
    const { h, r } = legacy('middle');
    unfoldNooks(h);
    const v = roomView(h, r.id);
    const run = h.measurements.find((m) => m.target.kind === 'run')!;
    const ids = (run.target as { walls: string[] }).walls;
    expect(runThrough(h, r.id, v.walls[0]!.id)).toEqual(ids);
    expect(runThrough(h, r.id, ids[2]!)).toEqual(ids);
    expect(runThrough(h, r.id, v.walls[1]!.id)).toBeNull(); // the wall into the nook
    const plain = newHome('P');
    const pr = addRoom(plain, plain.levels[0]!.id, 'R', rectSides(4000, 3000), { measured: true });
    expect(runThrough(plain, pr.id, roomView(plain, pr.id).walls[0]!.id)).toBeNull();
  });
});
