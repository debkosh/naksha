import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { check, counterIds, layout, pose, roomView, sampleHome, solve, toRecords, type Project } from '../src/index.js';
import { rules } from './helpers.js';

const source = JSON.parse(readFileSync(new URL('../../../apps/web/public/shared/sample.naksha.json', import.meta.url), 'utf8')) as Project;

describe('sample home (as Sudipta arranged it)', () => {
  const p = sampleHome(source, { ids: counterIds('h') });
  const living = p.rooms.find((r) => r.name === 'Living room')!;
  const v = roomView(p, living.id), L = layout(v, solve(v));
  const at = (name: string) => { const o = v.objects.find((x) => x.name === name)!; return { o, c: pose(o, v, L)!.centre }; };

  it('every record gets a fresh id, with all references kept', () => {
    const before = new Set(toRecords(source).map((r) => r.guid)), after = toRecords(p).map((r) => r.guid);
    expect(after.some((g) => before.has(g))).toBe(false);
    expect(new Set(after).size).toBe(after.length);
    expect(JSON.stringify(p)).not.toContain(source.rooms[0]!.id);
    expect(p.objects.length).toBe(source.objects.length);
    expect(p.objects.every((o) => o.anchors.every((a) => p.walls.some((w) => w.id === a.wall)))).toBe(true);
  });

  it('cove round the 3000 x 7000 living ceiling, 5 cm in', () => {
    const cove = at('Cove').o;
    expect(cove.path?.closed).toBe(true);
    const xs = cove.path!.pts.map((q) => q.x), ys = cove.path!.pts.map((q) => q.y);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([50, 2950, 50, 6950]);
  });

  it('keeps his arrangement: teal sofas, bookshelf, rocking chair, shoe cabinet, black cabinet over the fridge', () => {
    expect(at('Sofa').o).toMatchObject({ rot: 270, params: { color: '#2f6f73', seats: 3 } });
    expect(at('Sofa, 2 seater').o.params.color).toBe('#2f6f73');
    for (const n of ['Bookshelf, walnut and white', 'Rocking chair, white and honey', 'Shoe cabinet, maple and white', 'Wall cabinet', 'Foyer pendant']) expect(at(n).o).toBeDefined();
    const cab = at('Cabinet above fridge').o;
    expect(cab.params.color).toBe('#1d1d1f');
    expect(cab.snapshot.elevMm + cab.snapshot.heightMm).toBe(3000);
  });

  it('the Bluewud TV unit flush on the TV wall, the 55" TV above it', () => {
    const u = at('TV unit'), tv = at('TV');
    expect(u.o.def).toBe('storage.tvunit@1');
    expect(u.o.snapshot.heightMm).toBe(593);
    expect(u.c.y + 175).toBe(7000);
    expect(tv.o.snapshot.elevMm).toBe(800);
  });

  it('solves, and the clearance checks pass', () => {
    expect(solve(v).issues).toEqual([]);
    expect(check(p, rules).filter((f) => !f.ok)).toEqual([]);
  });
});
