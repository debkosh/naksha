import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { check, counterIds, layout, pose, roomView, sampleHome, solve, type RSFile } from '../src/index.js';
import { registry, rules } from './helpers.js';

const file = JSON.parse(readFileSync(new URL('../../defs/samples/home.roomsketch.json', import.meta.url), 'utf8')) as RSFile;

describe('sample home', () => {
  const p = sampleHome(file, registry(), { ids: counterIds('h'), at: '2026-11-29T00:00:00Z' });
  const living = p.rooms.find((r) => r.name === 'Living room')!;
  const v = roomView(p, living.id), L = layout(v, solve(v));
  const at = (name: string) => { const o = v.objects.find((x) => x.name === name)!; return { o, c: pose(o, v, L)!.centre }; };

  it('cove: four strips round the 3000 x 7000 ceiling, 5 cm in', () => {
    const cove = v.objects.filter((o) => o.name.startsWith('Cove'));
    expect(cove).toHaveLength(4);
    expect(at('Cove, kitchen side').c).toEqual({ x: 50, y: 3500 });
    expect(at('Cove, table side').c).toEqual({ x: 2950, y: 3500 });
    expect(at('Cove, balcony').c).toEqual({ x: 1500, y: 50 });
    expect(at('Cove, TV end').c).toEqual({ x: 1500, y: 6950 });
    expect(cove.map((o) => (o.snapshot.footprint as { rect: { w: number } }).rect.w).sort()).toEqual([2900, 2900, 6900, 6900]);
  });

  it('fridge cabinet is black and reaches the ceiling', () => {
    const { o } = at('Cabinet above fridge');
    expect(o.params.color).toBe('#1d1d1f');
    expect(o.snapshot.elevMm + o.snapshot.heightMm).toBe(3050);
  });

  it('teal sofa faces the TV; pinecone pendant in the foyer', () => {
    const s = at('Sofa');
    expect(s.o.params.color).toBe('#2f6f73');
    expect(s.o.rot).toBe(0);
    expect(at('Foyer pendant').c).toEqual({ x: 610, y: 7861 });
  });

  it('TV unit: the 140 cm Bluewud unit, 59.3 cm overall, flush on the TV wall, with the 55" TV above', () => {
    const u = at('TV unit'), tv = at('TV');
    expect(u.o.def).toBe('storage.tvunit@1');
    expect(u.o.snapshot.footprint).toEqual({ rect: { w: 1400, d: 350 } });
    expect(u.o.snapshot.heightMm).toBe(593);
    expect(u.o.anchors.map((a) => a.estMm)).toContain(0);
    expect(u.c.y + 175).toBe(7000); // back on the TV wall at y = 7000
    expect(tv.o.snapshot.elevMm).toBe(800);
  });

  it('still solves, and the clearance checks pass', () => {
    expect(solve(v).issues).toEqual([]);
    expect(check(p, rules).filter((f) => !f.ok)).toEqual([]);
  });
});
