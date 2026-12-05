import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  addLevel, addObject, addRoom, addSegment, setSegmentKind, check, counterIds, flipSegments, fromRecords, importRoomSketch, layout, lSides, moveObject,
  newHome, pose, rectSides, removeLevel, removeRoom, roomView, setIdFactory, setReading, solve, straighten, toRecords, updateObject, canonicalJSON, type RSFile,
} from '../src/index.js';
import { registry, rules } from './helpers.js';

setIdFactory(counterIds('e'));
const R = registry();

describe('editing', () => {
  it('builds a home with floors and rooms from templates', () => {
    const h = newHome('Flat');
    const up = addLevel(h, 'First floor');
    expect(h.levels.map((l) => l.name)).toEqual(['Ground floor', 'First floor']);
    const r1 = addRoom(h, h.levels[0]!.id, 'Living', rectSides(4000, 3000), { measured: true });
    const r2 = addRoom(h, up.id, 'Bed', lSides(4000, 3500, 1000, 1200), { measured: true });
    for (const r of [r1, r2]) { const v = roomView(h, r.id); const s = solve(v); expect(s.issues).toEqual([]); expect(layout(v, s).gapMm).toBe(0); }
    expect(roomView(h, r2.id).walls).toHaveLength(6);
    removeLevel(h, up.id);
    expect(h.rooms.map((r) => r.name)).toEqual(['Living']);
    expect(h.measurements.every((m) => 'id' in m.target && h.walls.some((w) => w.id === m.target.id))).toBe(true);
  });

  it('a first door on a wall brings a plain wall piece with it, and flips', () => {
    const h = newHome('F');
    const r = addRoom(h, h.levels[0]!.id, 'R', rectSides(4000, 3000), { measured: true });
    const w = roomView(h, r.id).walls[0]!;
    addSegment(h, w.id, 'door', { lengthMm: 900 });
    let segs = roomView(h, r.id).segments.get(w.id)!;
    expect(segs.map((s) => s.kind)).toEqual(['wall', 'door']);
    expect(solve(roomView(h, r.id)).values.get(segs[0]!.id)).toEqual({ mm: 2100, source: 'calculated' });
    flipSegments(h, w.id);
    segs = roomView(h, r.id).segments.get(w.id)!;
    expect(segs.map((s) => s.kind)).toEqual(['door', 'wall']);
  });

  it('corrections replace the last reading; later readings are kept', () => {
    const h = newHome('F');
    const r = addRoom(h, h.levels[0]!.id, 'R', rectSides(4000, 3000));
    const w = roomView(h, r.id).walls[0]!;
    const t0 = new Date('2026-11-29T10:00:00Z');
    setReading(h, { kind: 'wall', id: w.id }, 3000, undefined, t0);
    setReading(h, { kind: 'wall', id: w.id }, 3010, undefined, new Date(t0.getTime() + 60_000));
    expect(h.measurements).toHaveLength(1);
    setReading(h, { kind: 'wall', id: w.id }, 3020, undefined, new Date(t0.getTime() + 3600_000));
    expect(h.measurements.map((m) => m.valueMm)).toEqual([3010, 3020]);
    setReading(h, { kind: 'wall', id: w.id }, null);
    expect(h.measurements).toHaveLength(0);
  });

  it('places items where tapped, anchored to the nearest two walls', () => {
    const h = newHome('F');
    const r = addRoom(h, h.levels[0]!.id, 'R', rectSides(4000, 3000), { measured: true });
    const fan = addObject(h, r.id, R, 'fan.ceiling', { x: 1500, y: 1200 }, { preset: '1200' });
    const table = addObject(h, r.id, R, 'furniture.box', { x: 1000, y: 2000 }, { preset: 'dining-table-5x4ft' });
    const v = roomView(h, r.id), L = layout(v, solve(v));
    expect(pose(fan, v, L)!.centre).toEqual({ x: 1500, y: 1200 });
    const near = (q: { x: number; y: number }, x: number, y: number) => { expect(Math.abs(q.x - x)).toBeLessThanOrEqual(1); expect(Math.abs(q.y - y)).toBeLessThanOrEqual(1); };
    near(pose(table, v, L)!.centre, 1000, 2000);
    expect(table.anchors.map((a) => a.ref)).toEqual(['edge', 'edge']);
    updateObject(h, table.id, R, { rot: 90 });
    near(pose(table, roomView(h, r.id), L)!.centre, 1000, 2000);
    moveObject(h, fan.id, { x: 2000, y: 1500 });
    expect(pose(fan, roomView(h, r.id), L)!.centre).toEqual({ x: 2000, y: 1500 });
    removeRoom(h, r.id);
    expect(h.objects).toEqual([]);
  });

  it('straightens a hand-drawn L', () => {
    const pts: { x: number; y: number }[] = [];
    const path = [[0, 0], [0, 300], [200, 300], [200, 120], [120, 120], [120, 0], [0, 0]];
    for (let i = 0; i < path.length - 1; i++) for (let t = 0; t < 1; t += 0.05) {
      const [a, b] = [path[i]!, path[i + 1]!];
      pts.push({ x: a[0]! + (b[0]! - a[0]!) * t + Math.sin(i * 7 + t * 13) * 2, y: a[1]! + (b[1]! - a[1]!) * t + Math.cos(i * 5 + t * 11) * 2 });
    }
    const s = straighten(pts)!;
    expect(s).toHaveLength(6);
    expect(s[0]!.o).toBe('V');
  });
});

describe('records', () => {
  it('round-trips the sample home through sync records', () => {
    const file = JSON.parse(readFileSync(new URL('../../defs/samples/home.roomsketch.json', import.meta.url), 'utf8')) as RSFile;
    const p = importRoomSketch(file, R, { ids: counterIds('m'), at: '2026-11-29T00:00:00Z' });
    const recs = toRecords(p);
    expect(new Set(recs.map((r) => r.guid)).size).toBe(recs.length);
    expect(recs.every((r) => r.public.home === p.id)).toBe(true);
    const { homes, loose } = fromRecords(recs.reverse());
    expect(loose).toEqual([]);
    const sortAll = (x: typeof p) => ({ ...x, ...Object.fromEntries((['levels', 'rooms', 'walls', 'segments', 'measurements', 'objects'] as const).map((k) => [k, [...x[k]].sort((a, b) => (a.id < b.id ? -1 : 1))])) });
    expect(canonicalJSON(homes[0])).toBe(canonicalJSON(sortAll(p)));
    expect(check(homes[0]!, rules).every((f) => f.ok)).toBe(true);
  });

  it('changing a piece to another kind resets what belonged to the old kind', () => {
    const h = newHome('k');
    const r = addRoom(h, h.levels[0]!.id, 'R', rectSides(3000, 2000), { measured: true });
    const w = h.walls.find((x) => x.parent === r.id)!;
    const s = addSegment(h, w.id, 'wall');
    setSegmentKind(h, s.id, 'door');
    expect(h.segments.find((x) => x.id === s.id)).toMatchObject({ kind: 'door', swing: 'in', hinge: 'start', topMm: 2130 });
    setSegmentKind(h, s.id, 'wall');
    const back = h.segments.find((x) => x.id === s.id)!;
    expect([back.swing, back.hinge, back.topMm]).toEqual([undefined, undefined, undefined]);
  });
});
