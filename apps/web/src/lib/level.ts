import { ceilingOf, layout, pose, rotate, roomView, solve, toWorld, type Project, type Pt, type Room, type Shape, type WorldShape } from '@debkosh/naksha-core';

/* A floor's rooms in floor coordinates: each room's layout, rotated and moved by its place. */

export interface PlacedRoom {
  room: Room;
  outline: Pt[];
  walls: { id: string; a: Pt; b: Pt; inward: Pt; pieces: { a: Pt; b: Pt; kind: string; top?: number; sill?: number }[] }[];
  objects: { id: string; name: string; def: string; /** Unit vector in the item's own frame pointing away from the wall it's anchored nearest to. */ front: Pt; params: Record<string, unknown>; local: Shape; zones: Record<string, Shape>; foot: WorldShape; tags: string[]; heightMm: number; elevMm: number; symbol?: string; rot: number; centre: Pt; /** A line item's points, relative to its centre. */ path?: { pts: Pt[]; closed?: boolean } }[];
  ceilingMm: number;
  areaM2: number;
  bounds: { x0: number; y0: number; x1: number; y1: number };
}

export function placeRoom(p: Project, room: Room): PlacedRoom {
  const v = roomView(p, room.id), s = solve(v, p.settings.toleranceMm), L = layout(v, s);
  const T = (q: Pt) => { const r = rotate(q, room.place.rot); return { x: r.x + room.place.x, y: r.y + room.place.y }; };
  const N = (q: Pt) => rotate(q, room.place.rot);
  const outline = L.walls.map((w) => T(w.start));
  let area = 0;
  for (let i = 0; i < outline.length; i++) { const a = outline[i]!, b = outline[(i + 1) % outline.length]!; area += a.x * b.y - b.x * a.y; }
  const walls = L.walls.map((w) => {
    const segs = v.segments.get(w.id) ?? [];
    const vals = segs.map((sg) => s.values.get(sg.id)?.mm ?? null);
    const known = vals.reduce<number>((a, x) => a + (x && x > 0 ? x : 0), 0), unk = vals.filter((x) => !(x && x > 0)).length;
    const each = unk ? Math.max(w.len - known, 0) / unk : 0;
    let t = 0;
    const at = (d: number) => T({ x: w.start.x + w.dir.x * Math.min(d, w.len), y: w.start.y + w.dir.y * Math.min(d, w.len) });
    const pieces = segs.length ? segs.map((sg, k) => {
      const len = vals[k] && vals[k]! > 0 ? vals[k]! : each;
      const pc = { a: at(t), b: at(t + len), kind: sg.kind, ...(sg.topMm != null ? { top: sg.topMm } : {}), ...(sg.sillMm != null ? { sill: sg.sillMm } : {}) };
      t += len;
      return pc;
    }) : [{ a: T(w.start), b: T(w.end), kind: 'wall' }];
    return { id: w.id, a: T(w.start), b: T(w.end), inward: N(w.inward), pieces };
  });
  const objects = v.objects.flatMap((o) => {
    const ps = pose(o, v, L);
    if (!ps) return [];
    const world = { centre: T(ps.centre), rot: ps.rot + room.place.rot };
    // which way it faces: away from the closer of its two anchor walls, in its own frame
    const near = [...o.anchors].sort((a, b) => Math.abs(a.estMm) - Math.abs(b.estMm))[0]!;
    const nw = L.byId.get(near.wall);
    const front = nw ? rotate(nw.inward, -ps.rot) : { x: 0, y: 1 };
    return [{ id: o.id, front: { x: Math.round(front.x), y: Math.round(front.y) }, name: o.name, def: o.def.split('@')[0]!, params: o.params, local: o.snapshot.footprint, zones: o.snapshot.zones, foot: toWorld(o.snapshot.footprint, world), tags: o.snapshot.tags, heightMm: o.snapshot.heightMm, elevMm: o.snapshot.elevMm, ...(o.snapshot.symbol ? { symbol: o.snapshot.symbol } : {}), rot: world.rot, centre: world.centre, ...(o.path?.pts.length ? { path: { pts: o.path.pts.map((q) => ({ x: q.x - ps.centre.x, y: q.y - ps.centre.y })), ...(o.path.closed ? { closed: true } : {}) } } : {}) }];
  });
  const xs = outline.map((q) => q.x), ys = outline.map((q) => q.y);
  return {
    room, outline, walls, objects, ceilingMm: ceilingOf(p, room.id),
    areaM2: Math.abs(area) / 2 / 1e6,
    bounds: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
  };
}

export const placeLevel = (p: Project, level: string) => p.rooms.filter((r) => r.parent === level).map((r) => placeRoom(p, r));
