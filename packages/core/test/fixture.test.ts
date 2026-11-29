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

  it('imports both rooms with nothing dropped', () => {
    expect(p.rooms.map((r) => r.name)).toEqual(['Living room', 'Room 5']);
    expect(v.walls).toHaveLength(6);
    expect(v.objects).toHaveLength(17); // 8 fans/lights/pendant + 9 furniture
    expect(p.objects.every((o) => o.snapshot.footprint)).toBe(true);
  });

  it('solves walls A–F with no conflicts', () => {
    expect(s.issues).toEqual([]);
    const want: Record<string, [number, string]> = {
      'A–B': [8723, 'calculated'], 'B–C': [1220, 'entered'], 'C–D': [1723, 'entered'],
      'D–E': [1780, 'calculated'], 'E–F': [7000, 'entered'], 'F–A': [3000, 'entered'],
    };
    for (const [k, [val, src]] of Object.entries(want)) expect(mm(byLabel[k]!.id), k).toEqual({ mm: val, source: src });
    expect(layout(v, s).gapMm).toBe(0);
  });

  it('fills the unknown wall pieces on A–B and E–F', () => {
    const seg = (wall: string) => v.segments.get(byLabel[wall]!.id)!;
    const ab = seg('A–B');
    expect(ab.map((x) => x.kind)).toEqual(['wall', 'door2', 'wall', 'nook', 'wall', 'door', 'wall', 'door', 'wall']);
    expect(ab.map((x) => mm(x.id).mm)).toEqual([601, 915, 162, 1213, 303, 795, 3362, 992, 380]);
    expect(mm(ab[6]!.id).source).toBe('calculated');
    expect(ab[1]!.swing).toBe('out');
    expect(ab[3]).toMatchObject({ kind: 'nook', depthMm: 750, topMm: 2130 });
    const ef = seg('E–F');
    expect(ef.map((x) => mm(x.id).mm)).toEqual([3660, 1180, 2160]);
    expect(ef[1]).toMatchObject({ kind: 'opening', topMm: 2740 });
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
