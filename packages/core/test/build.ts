import { counterIds, FORMAT, keysFor, type Measurement, type Project } from '../src/index.js';

/** A project with one room whose outline follows `pts` (mm), all walls measured. */
export function roomFromPoints(pts: { x: number; y: number }[], opts: { sketchScale?: number[] } = {}) {
  const id = counterIds('t');
  const level = id(), room = id();
  const n = pts.length, keys = keysFor(n);
  const walls = pts.map((a, i) => {
    const b = pts[(i + 1) % n]!, dx = b.x - a.x, dy = b.y - a.y;
    const dir = dx > 0 ? 0 : dx < 0 ? 180 : dy > 0 ? 90 : 270;
    const len = Math.abs(dx) + Math.abs(dy);
    return { id: id(), parent: room, order: keys[i]!, dir, sketchLen: len * (opts.sketchScale?.[i] ?? 1) / 100, len };
  });
  const ms: Measurement[] = walls.map((w) => ({ id: id(), target: { kind: 'wall', id: w.id }, valueMm: w.len, source: 'entered', at: '2026-11-29T00:00:00Z' }));
  const p: Project = {
    format: FORMAT, id: id(), name: 't', settings: { unit: 'mm', toleranceMm: 5, wallThicknessMm: 150 },
    levels: [{ id: level, order: 'V', name: 'G' }],
    rooms: [{ id: room, parent: level, order: 'V', name: 'r', place: { x: 0, y: 0, rot: 0 } }],
    walls: walls.map(({ len: _l, ...w }) => w), segments: [], measurements: ms, objects: [],
  };
  return { p, room, walls, id };
}

/** An x-monotone orthogonal "skyline" room: columns of given widths and heights. */
export function skyline(widths: number[], heights: number[]) {
  const pts = [{ x: 0, y: 0 }];
  const W = widths.reduce((a, b) => a + b, 0);
  pts.push({ x: W, y: 0 });
  let x = W;
  for (let i = widths.length - 1; i >= 0; i--) {
    pts.push({ x, y: -heights[i]! });
    x -= widths[i]!;
    pts.push({ x, y: -heights[i]! });
  }
  return pts;
}
