import type { Id } from '../util/ids.js';
import type { Mm } from '../units/index.js';
import type { PlacedObject, Shape } from '../schema/types.js';
import { targetKey, type RoomView } from './index.js';
import { unitDir, type Solution } from '../solver/index.js';

export interface Pt { x: number; y: number; }

export interface WallGeom {
  id: Id;
  start: Pt;
  end: Pt;
  dir: Pt;
  /** Points into the room. */
  inward: Pt;
  len: Mm;
  /** True when the length came from the sketch's scale, not from a measurement. */
  estimated: boolean;
}

export interface Layout {
  walls: WallGeom[];
  byId: Map<Id, WallGeom>;
  /** Distance between the last corner and the first; 0 when the outline closes. */
  gapMm: number;
}

/**
 * Corner coordinates in mm, first corner at the origin. Unknown lengths are drawn to
 * the sketch's scale (median of measured/sketch ratios) and flagged as estimates.
 */
export function layout(v: RoomView, s: Solution): Layout {
  const ratios = v.walls
    .map((w) => { const mm = s.values.get(w.id)?.mm; return mm && mm > 0 && w.sketchLen > 0 ? mm / w.sketchLen : null; })
    .filter((r): r is number => r !== null)
    .sort((a, b) => a - b);
  const k = ratios.length ? ratios[ratios.length >> 1]! : 1;
  let p: Pt = { x: 0, y: 0 };
  const raw = v.walls.map((w) => {
    const mm = s.values.get(w.id)?.mm;
    const est = !(mm != null && mm > 0);
    const len = est ? Math.round(w.sketchLen * k) : mm!;
    const dir = unitDir(w.dir);
    const start = p, end = { x: p.x + dir.x * len, y: p.y + dir.y * len };
    p = end;
    return { id: w.id, start, end, dir, len, estimated: est };
  });
  let area = 0;
  for (const w of raw) area += w.start.x * w.end.y - w.end.x * w.start.y;
  const sg = area >= 0 ? 1 : -1;
  const walls = raw.map((w) => ({ ...w, inward: { x: -w.dir.y * sg, y: w.dir.x * sg } }));
  return { walls, byId: new Map(walls.map((w) => [w.id, w])), gapMm: Math.hypot(p.x, p.y) };
}

const rad = (deg: number) => (deg * Math.PI) / 180;
export function rotate(q: Pt, deg: number): Pt {
  if (!deg) return q;
  const c = Math.round(Math.cos(rad(deg)) * 1e12) / 1e12, s = Math.round(Math.sin(rad(deg)) * 1e12) / 1e12;
  return { x: q.x * c - q.y * s, y: q.x * s + q.y * c };
}

/** Lowest value of q·n over the (rotated) shape. */
export function minAlong(shape: Shape, rot: number, n: Pt): number {
  if ('circle' in shape) {
    const c = rotate({ x: shape.circle.cx ?? 0, y: shape.circle.cy ?? 0 }, rot);
    return c.x * n.x + c.y * n.y - shape.circle.r;
  }
  const pts = 'rect' in shape
    ? (() => { const { w, d, cx = 0, cy = 0 } = shape.rect; return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: cx + (a! * w) / 2, y: cy + (b! * d) / 2 })); })()
    : shape.points;
  return Math.min(...pts.map((q) => { const r = rotate(q, rot); return r.x * n.x + r.y * n.y; }));
}

export interface Pose { centre: Pt; rot: number; }

/**
 * Where an object sits: each anchor fixes its distance from one wall along that wall's
 * inward normal. Two non-parallel walls give a point.
 */
export function pose(o: PlacedObject, v: RoomView, L: Layout): Pose | null {
  if (o.path?.pts.length) return { centre: pathCentre(o.path.pts), rot: 0 };
  const rows = o.anchors.map((a, i) => {
    const w = L.byId.get(a.wall);
    if (!w) return null;
    const m = v.readings.get(targetKey({ kind: 'offset', id: o.id, anchor: i as 0 | 1 }));
    const d = m ? m.valueMm : a.estMm;
    const n = w.inward;
    // centre·n = d + wallStart·n  (+ how far the footprint reaches toward the wall, for edge anchors)
    const reach = a.ref === 'edge' ? -minAlong(o.snapshot.footprint, o.rot, n) : 0;
    return { n, r: d + w.start.x * n.x + w.start.y * n.y + reach };
  });
  const [a, b] = rows;
  if (!a || !b) return null;
  const det = a.n.x * b.n.y - a.n.y * b.n.x;
  if (Math.abs(det) < 1e-9) return null;
  return { centre: { x: (a.r * b.n.y - a.n.y * b.r) / det, y: (a.n.x * b.r - a.r * b.n.x) / det }, rot: o.rot };
}

/** Middle of a line item's points (the centre of their bounding box). */
export function pathCentre(pts: Pt[]): Pt {
  const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}
/** Length of a line through the points, back to the first when closed. */
export function pathLength(pts: Pt[], closed = false): number {
  let t = 0;
  for (let i = 1; i < pts.length; i++) t += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
  if (closed && pts.length > 2) t += Math.hypot(pts[0]!.x - pts.at(-1)!.x, pts[0]!.y - pts.at(-1)!.y);
  return t;
}

/** A shape in room coordinates. */
export type WorldShape =
  | { kind: 'circle'; c: Pt; r: number }
  | { kind: 'poly'; pts: Pt[] } // closed rectangle, 4 points
  | { kind: 'points'; pts: Pt[] };

export function toWorld(shape: Shape, p: Pose): WorldShape {
  const T = (q: Pt) => { const r = rotate(q, p.rot); return { x: p.centre.x + r.x, y: p.centre.y + r.y }; };
  if ('circle' in shape) return { kind: 'circle', c: T({ x: shape.circle.cx ?? 0, y: shape.circle.cy ?? 0 }), r: shape.circle.r };
  if ('rect' in shape) {
    const { w, d, cx = 0, cy = 0 } = shape.rect;
    return { kind: 'poly', pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => T({ x: cx + (a! * w) / 2, y: cy + (b! * d) / 2 })) };
  }
  return { kind: 'points', pts: shape.points.map(T) };
}
