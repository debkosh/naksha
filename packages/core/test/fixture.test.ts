import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { check, counterIds, importRoomSketch, layout, pose, roomView, toWorld, solve, targetKey, wallLabel, type RSFile } from '../src/index.js';
import { registry, rules } from './helpers.js';

const file = JSON.parse(readFileSync(new URL('../../defs/samples/home.roomsketch.json', import.meta.url), 'utf8')) as RSFile;
const project = () => importRoomSketch(file, registry(), { ids: counterIds('m'), at: '2026-11-29T00:00:00Z' });

describe('fixture: living room (Room Sketch default, 2026-11-29)', () => {
  const p = project();
  const living = p.rooms.find((r) => r.name === 'Living room')!;
  const v = roomView(p, living.id);
  const s = solve(v);
  const mm = (id: string) => s.values.get(id)!;
  const byLabel = Object.fromEntries(v.walls.map((w, i) => [wallLabel(i, v.walls.length), w]));

  it('imports both rooms with nothing dropped; the nook is part of the outline', () => {
    expect(p.rooms.map((r) => r.name)).toEqual(['Living room', 'Room 5']);
    expect(v.walls).toHaveLength(10); // 6 walls, with the fridge nook as 3 more and A–B split around it
    expect(v.objects).toHaveLength(17);
    expect(p.objects.every((o) => o.snapshot.footprint)).toBe(true);
    expect(p.segments.some((x) => (x.kind as string) === 'nook')).toBe(false);
  });

  it('solves every wall with no conflicts', () => {
    expect(s.issues).toEqual([]);
    // walls in drawing order: [label, direction, mm, source]
    const want: [string, number, number, string][] = [
      ['A–B', 90, 1678, 'calculated'], // wall 60.1 + double door 91.5 + wall 16.2
      ['B–C', 180, 750, 'entered'], // into the nook
      ['C–D', 90, 1213, 'entered'], // back of the nook
      ['D–E', 0, 750, 'entered'], // out of the nook
      ['E–F', 90, 5832, 'calculated'], // the rest of the old A–B
      ['F–G', 0, 1220, 'entered'],
      ['G–H', 270, 1723, 'entered'],
      ['H–I', 0, 1780, 'calculated'],
      ['I–J', 270, 7000, 'entered'],
      ['J–A', 180, 3000, 'entered'],
    ];
    want.forEach(([k, dir, val, src], i) => {
      expect(wallLabel(i, 10), k).toBe(k);
      expect(v.walls[i]!.dir, k).toBe(dir);
      expect(mm(v.walls[i]!.id), k).toEqual({ mm: val, source: src });
    });
    expect(layout(v, s).gapMm).toBe(0);
  });

  it('keeps the end-to-end reading checks and fills the unknown pieces', () => {
    const seg = (wall: string) => v.segments.get(byLabel[wall]!.id)!;
    expect(seg('A–B').map((x) => [x.kind, mm(x.id).mm])).toEqual([['wall', 601], ['door2', 915], ['wall', 162]]);
    expect(seg('A–B')[1]!.swing).toBe('out');
    const ef = seg('E–F');
    expect(ef.map((x) => [x.kind, mm(x.id).mm])).toEqual([['wall', 303], ['door', 795], ['wall', 3362], ['door', 992], ['wall', 380]]);
    expect(mm(ef[2]!.id).source).toBe('calculated');
    const ij = seg('I–J');
    expect(ij.map((x) => mm(x.id).mm)).toEqual([3660, 1180, 2160]);
    expect(ij[1]).toMatchObject({ kind: 'opening', topMm: 2740 });
  });

  it('keeps the ceiling height', () => {
    expect(v.readings.get(targetKey({ kind: 'ceiling', id: living.id }))!.valueMm).toBe(3050);
  });

  it('places the fans 1500 from the side walls and at 1740 / 1685 from the end walls', () => {
    const L = layout(v, s);
    const at = (name: string) => pose(v.objects.find((o) => o.name === name)!, v, L)!.centre;
    expect(at('Fan 2 (dining)')).toEqual({ x: 1500, y: 1740 });
    expect(at('Fan 1 (TV end)')).toEqual({ x: 1500, y: 7000 - 1685 });
    expect(at('Dining pendant')).toEqual({ x: 2390, y: 1162 });
  });

  it('the linear pendant clears the dining fan', () => {
    const f = check(p, rules).filter((x) => x.rule === 'pendant-support-vs-fan');
    const dining = f.find((x) => p.objects.find((o) => o.id === x.other)!.name === 'Fan 2 (dining)')!;
    // nearest support is 940 mm from the fan centre; sweep radius 600, so 340 clear against 150 needed
    expect(dining).toMatchObject({ ok: true, gapMm: 340, minMm: 150 });
    // both supports from the fan centre: spec says 94.1 and 123.3 cm, 75 needed
    const L = layout(v, s);
    const pend = v.objects.find((o) => o.name === 'Dining pendant')!;
    const sup = toWorld(pend.snapshot.zones.supports!, pose(pend, v, L)!);
    const d = sup.kind === 'points' ? sup.pts.map((q) => Math.round(Math.hypot(q.x - 1500, q.y - 1740))).sort((a, b) => a - b) : [];
    expect(d).toEqual([940, 1233]);
    expect(Math.min(...d)).toBeGreaterThanOrEqual(600 + 150);
    expect(f.every((x) => x.ok)).toBe(true);
  });

  it('flags a pendant moved into the sweep', () => {
    const q = project();
    const pend = q.objects.find((o) => o.name === 'Dining pendant')!;
    pend.anchors[0].estMm = 1100; // and drop the measured offset so the estimate is used
    q.measurements = q.measurements.filter((m) => !(m.target.kind === 'offset' && m.target.id === pend.id && m.target.anchor === 0));
    const bad = check(q, rules).find((x) => x.subject === pend.id && !x.ok);
    expect(bad?.message).toMatch(/Dining pendant: a support is -?\d+ mm outside the sweep of Fan 2 \(dining\); it needs 150 mm\./);
  });
});
