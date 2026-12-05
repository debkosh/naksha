import { keyBetween, uuidv7, type Id, type IdFactory } from '../util/ids.js';
import type { Mm } from '../units/index.js';
import { FORMAT, type Anchor, type Level, type MeasureTarget, type ParamValue, type PlacedObject, type Project, type Room, type Segment, type SegmentKind, type Snapshot, type Wall } from '../schema/types.js';
import { roomView, targetIds, targetKey } from '../model/index.js';
import { layout, minAlong, pathCentre, pathLength, pose, type Pt } from '../model/geometry.js';
import { solve } from '../solver/index.js';
import { sidesToWalls, type Side } from '../sketch/index.js';
import { defaults, snapshot, type Registry } from '../defs/index.js';

/*
 * Edits on a project, in place. Each returns the new record (if any). Callers that want
 * undo snapshot the project before calling (structuredClone is enough: it's plain data).
 */

let ids: IdFactory = () => uuidv7();
/** Swap the id source (tests use counterIds). */
export function setIdFactory(f: IdFactory) { ids = f; }
export const newId = () => ids();

const lastOrder = (xs: { order: string }[]) => xs.reduce<string | undefined>((m, x) => (m === undefined || x.order > m ? x.order : m), undefined);
const sorted = <T extends { order: string }>(xs: T[]) => [...xs].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));

export function newHome(name: string): Project {
  const p: Project = {
    format: FORMAT, id: ids(), name,
    settings: { unit: 'cm', toleranceMm: 5, wallThicknessMm: 150 },
    levels: [], rooms: [], walls: [], segments: [], measurements: [], objects: [],
  };
  addLevel(p, 'Ground floor');
  return p;
}

export function addLevel(p: Project, name: string): Level {
  const l: Level = { id: ids(), order: keyBetween(lastOrder(p.levels), undefined), name };
  p.levels.push(l);
  return l;
}

/** A room from an outline (sketch units or mm). With `measured`, wall lengths are entered as readings. */
export function addRoom(p: Project, level: Id, name: string, sides: Side[], opts: { measured?: boolean; place?: Room['place'] } = {}): Room {
  const siblings = p.rooms.filter((r) => r.parent === level);
  const room: Room = { id: ids(), parent: level, order: keyBetween(lastOrder(siblings), undefined), name, place: opts.place ?? nextPlace(p, level) };
  p.rooms.push(room);
  let prev: string | undefined;
  for (const w of sidesToWalls(sides)) {
    prev = keyBetween(prev, undefined);
    const wall: Wall = { id: ids(), parent: room.id, order: prev, dir: w.dir, sketchLen: w.sketchLen };
    p.walls.push(wall);
    if (opts.measured) setReading(p, { kind: 'wall', id: wall.id }, Math.round(w.sketchLen));
  }
  return room;
}

/** Lay a floor's rooms out left to right, a wall thickness apart (for imports that have no layout). */
export function arrangeLevel(p: Project, level: Id) {
  let x = 0;
  for (const r of sorted(p.rooms.filter((q) => q.parent === level))) {
    const v = roomView(p, r.id), L = layout(v, solve(v));
    const xs = L.walls.map((w) => w.start.x), ys = L.walls.map((w) => w.start.y);
    r.place = { x: x - Math.min(...xs), y: -Math.min(...ys), rot: 0 };
    x += Math.max(...xs) - Math.min(...xs) + p.settings.wallThicknessMm;
  }
}

/** Put a new room to the right of the level's others in the Floor view. */
function nextPlace(p: Project, level: Id): Room['place'] {
  let x = 0;
  for (const r of p.rooms.filter((q) => q.parent === level)) {
    const v = roomView(p, r.id), L = layout(v, solve(v));
    const xs = L.walls.map((w) => w.start.x);
    x = Math.max(x, r.place.x + Math.max(...xs) - Math.min(...xs) + p.settings.wallThicknessMm);
  }
  return { x, y: 0, rot: 0 };
}

/** Replace a room's outline. Segments and readings of walls that no longer exist go too. */
export function redrawRoom(p: Project, room: Id, sides: Side[]) {
  const old = p.walls.filter((w) => w.parent === room).map((w) => w.id);
  old.forEach((w) => removeWall(p, w));
  let prev: string | undefined;
  for (const w of sidesToWalls(sides)) {
    prev = keyBetween(prev, undefined);
    p.walls.push({ id: ids(), parent: room, order: prev, dir: w.dir, sketchLen: w.sketchLen });
  }
}

function removeWall(p: Project, wall: Id) {
  const segs = p.segments.filter((s) => s.parent === wall).map((s) => s.id);
  const gone = new Set([wall, ...segs]);
  p.segments = p.segments.filter((s) => s.parent !== wall);
  p.walls = p.walls.filter((w) => w.id !== wall);
  p.measurements = p.measurements.filter((m) => !targetIds(m.target).some((x) => gone.has(x)));
}

export function removeRoom(p: Project, room: Id) {
  p.walls.filter((w) => w.parent === room).forEach((w) => removeWall(p, w.id));
  const objs = new Set(p.objects.filter((o) => o.parent === room).map((o) => o.id));
  p.objects = p.objects.filter((o) => o.parent !== room);
  p.rooms = p.rooms.filter((r) => r.id !== room);
  if (p.snapshots) p.snapshots = p.snapshots.filter((s) => s.parent !== room);
  p.measurements = p.measurements.filter((m) => !targetIds(m.target).some((x) => objs.has(x) || x === room));
}

export function removeLevel(p: Project, level: Id) {
  p.rooms.filter((r) => r.parent === level).forEach((r) => removeRoom(p, r.id));
  p.levels = p.levels.filter((l) => l.id !== level);
}

/** Readings made within this window are corrections and replace the previous one. */
const CORRECTION_MS = 5 * 60_000;

/**
 * Set the value for a target. null clears all its readings. A value typed soon after the
 * previous reading replaces it (a correction); later it is kept as a new reading.
 */
export function setReading(p: Project, target: MeasureTarget, valueMm: Mm | null, note?: string, now = new Date()) {
  const k = targetKey(target);
  const mine = p.measurements.filter((m) => targetKey(m.target) === k);
  if (valueMm === null) { p.measurements = p.measurements.filter((m) => targetKey(m.target) !== k); return; }
  const latest = mine.sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  if (latest && latest.source === 'entered' && now.getTime() - Date.parse(latest.at) < CORRECTION_MS) {
    latest.valueMm = Math.round(valueMm); latest.at = now.toISOString();
    if (note !== undefined) latest.note = note;
    return latest;
  }
  const m = { id: ids(), target, valueMm: Math.round(valueMm), source: 'entered' as const, at: now.toISOString(), ...(note ? { note } : {}) };
  p.measurements.push(m);
  return m;
}

export function addSegment(p: Project, wall: Id, kind: SegmentKind, opts: Partial<Pick<Segment, 'swing' | 'hinge' | 'topMm' | 'sillMm'>> & { lengthMm?: Mm } = {}): Segment {
  const existing = sorted(p.segments.filter((s) => s.parent === wall));
  // A wall's first opening also needs the plain wall around it to add up.
  if (!existing.length && kind !== 'wall') existing.push(addSegment(p, wall, 'wall'));
  const s: Segment = { id: ids(), parent: wall, order: keyBetween(lastOrder(existing), undefined), kind, ...defaultsFor(kind), ...stripLen(opts) };
  p.segments.push(s);
  if (opts.lengthMm != null) setReading(p, { kind: 'segment', id: s.id }, opts.lengthMm);
  return s;
}
/** Change a piece's kind; what only the old kind had (swing, sill, top) goes, and the new kind's usual values come in. */
export function setSegmentKind(p: Project, seg: Id, kind: SegmentKind) {
  const s = p.segments.find((x) => x.id === seg);
  if (!s || s.kind === kind) return;
  delete s.swing; delete s.hinge; delete s.sillMm; delete s.topMm;
  Object.assign(s, { kind }, defaultsFor(kind));
}
const stripLen = <T extends { lengthMm?: Mm }>(o: T) => { const { lengthMm: _l, ...r } = o; return r; };
function defaultsFor(kind: SegmentKind): Partial<Segment> {
  switch (kind) {
    case 'door': return { swing: 'in', hinge: 'start', topMm: 2130 };
    case 'door2': return { swing: 'in', topMm: 2130 };
    case 'sliding': case 'opening': return { topMm: 2130 };
    case 'window': return { sillMm: 900, topMm: 2100 };
    default: return {};
  }
}

export function removeSegment(p: Project, seg: Id) {
  p.segments = p.segments.filter((s) => s.id !== seg);
  p.measurements = p.measurements.filter((m) => !(m.target.kind === 'segment' && m.target.id === seg));
}

/** Move a segment one place along its wall (-1 toward the start, +1 toward the end). */
export function moveSegment(p: Project, seg: Id, step: -1 | 1) {
  const s = p.segments.find((x) => x.id === seg);
  if (!s) return;
  const list = sorted(p.segments.filter((x) => x.parent === s.parent));
  const i = list.indexOf(s), j = i + step;
  if (j < 0 || j >= list.length) return;
  const a = list[i]!, b = list[j]!;
  [a.order, b.order] = [b.order, a.order];
}

/** Reverse the order of a wall's segments (they were entered from the other corner). */
export function flipSegments(p: Project, wall: Id) {
  const list = sorted(p.segments.filter((s) => s.parent === wall));
  const orders = list.map((s) => s.order);
  list.reverse().forEach((s, i) => (s.order = orders[i]!));
}

export function ceilingOf(p: Project, room: Id, fallback = 2700): Mm {
  const ms = p.measurements.filter((m) => m.target.kind === 'ceiling' && m.target.id === room).sort((a, b) => (a.at < b.at ? 1 : -1));
  return ms[0]?.valueMm ?? fallback;
}

/**
 * Place an item at a point in room coordinates. It anchors to the nearest wall on each axis
 * (two walls that aren't parallel), measured to its centre, or to its near edge for items
 * that mount by an edge (furniture).
 */
export function addObject(p: Project, room: Id, defs: Registry, ref: string, at: Pt, opts: { preset?: string; name?: string; params?: Record<string, ParamValue>; rot?: PlacedObject['rot'] } = {}): PlacedObject {
  const d = defs.get(ref);
  if (d.abstract) throw new Error(`${d.id} is a base, not an item`);
  const params = { ...defaults(d), ...(opts.preset ? d.presets[opts.preset]?.params : {}), ...opts.params };
  const pl = opts.preset ? d.presets[opts.preset]?.label : undefined;
  // "55 inch" reads as "TV 55 inch"; a preset with a proper name ("Floor lamp") stands alone
  const name = opts.name ?? (pl ? (/^\d/.test(pl) ? `${d.name} ${pl}` : pl) : d.name);
  const siblings = p.objects.filter((o) => o.parent === room);
  const o: PlacedObject = {
    id: ids(), parent: room, order: keyBetween(lastOrder(siblings), undefined), name,
    def: `${d.id}@${d.version}`, ...(opts.preset ? { preset: opts.preset } : {}), params, rot: opts.rot ?? 0,
    anchors: [{ wall: '', ref: 'centre', estMm: 0 }, { wall: '', ref: 'centre', estMm: 0 }],
    snapshot: snapshot(d, params, { ceilingMm: ceilingOf(p, room) }, name),
  };
  p.objects.push(o);
  anchorAt(p, o, at, d.mount?.anchor ?? 'centre');
  // furniture dropped within 15 cm of a wall (or into it) goes flat against it
  if ((d.mount?.anchor ?? 'centre') === 'edge') for (const a of o.anchors) if (a.estMm < 150) a.estMm = 0;
  // wall-mounted items (a TV), and floor items that stand against a wall (a sofa) when
  // dropped within 60 cm of one, turn their back to the nearest wall and sit flush
  // LED strips: wall-mounted, but only pulled onto a wall when dropped within 60 cm of one
  const strip = d.tags.includes('strip');
  const nearWall = (d.mount?.against === 'wall' || strip) && Math.abs(o.anchors[0].estMm) < 600;
  if (((d.mount?.surface === 'wall' && !strip) || nearWall) && opts.rot === undefined) {
    const v = roomView(p, room), L = layout(v, solve(v, p.settings.toleranceMm));
    const w = L.byId.get(o.anchors[0].wall);
    if (w) {
      const r = Math.round((Math.atan2(-w.inward.x, w.inward.y) * 180) / Math.PI);
      let rot = ((((r % 360) + 360) % 360) / 90 | 0) * 90;
      if (d.mount?.rotations && !d.mount.rotations.includes(rot)) rot %= 180; // a strip only runs one of two ways
      o.rot = rot as PlacedObject['rot'];
      const ref = d.mount?.anchor ?? 'centre';
      anchorAt(p, o, at, ref);
      if (ref === 'edge') o.anchors[0].estMm = 0;
      else if (strip) o.anchors[0].estMm = 50; // cove position: 5 cm in from the wall
    }
  }
  if (strip) toPath(p, o, defs);
  return o;
}

/** A strip placed as a box becomes a line of two points, where the box's long side runs. */
function toPath(p: Project, o: PlacedObject, defs: Registry) {
  const v = roomView(p, o.parent), ps = pose(o, v, layout(v, solve(v, p.settings.toleranceMm)));
  if (!ps) return;
  const half = Number(o.params.length ?? 1000) / 2, a = (ps.rot * Math.PI) / 180;
  const dx = Math.round(Math.cos(a) * half), dy = Math.round(Math.sin(a) * half);
  o.path = { pts: [{ x: Math.round(ps.centre.x) - dx, y: Math.round(ps.centre.y) - dy }, { x: Math.round(ps.centre.x) + dx, y: Math.round(ps.centre.y) + dy }] };
  o.rot = 0;
  refreshSnapshot(p, o, defs);
}

/** Set a line item's points (room mm) and whether it closes on itself. */
export function setPath(p: Project, obj: Id, defs: Registry, pts: Pt[], closed?: boolean) {
  const o = p.objects.find((x) => x.id === obj);
  if (!o || pts.length < 2) return;
  o.path = { pts: pts.map((q) => ({ x: Math.round(q.x), y: Math.round(q.y) })), ...((closed ?? o.path?.closed) && pts.length > 2 ? { closed: true } : {}) };
  refreshSnapshot(p, o, defs);
}

/** Move an item one step up or down in the plan's drawing order (where items overlap). */
export function setLayer(p: Project, obj: Id, step: 1 | -1) {
  const o = p.objects.find((x) => x.id === obj);
  if (!o) return;
  o.layer = (o.layer ?? (o.snapshot.tags.includes('furniture') ? 0 : 1)) + step;
}

/**
 * Cove lighting: an LED strip along every wall of a room, `inset` in from the wall and just
 * under the ceiling. Returns the strips added.
 */
export function addCove(p: Project, room: Id, defs: Registry, opts: { inset?: Mm; below?: Mm; params?: Record<string, ParamValue> } = {}): PlacedObject[] {
  const inset = opts.inset ?? 50;
  const v = roomView(p, room), L = layout(v, solve(v, p.settings.toleranceMm));
  const n = L.walls.length;
  if (n < 3) return [];
  // one closed line, `inset` in from every wall: each corner moves in along both walls' normals
  const pts = L.walls.map((w, i) => {
    const prev = L.walls[(i - 1 + n) % n]!;
    return { x: w.start.x + (w.inward.x + prev.inward.x) * inset, y: w.start.y + (w.inward.y + prev.inward.y) * inset };
  });
  const o = addObject(p, room, defs, 'light.strip', pts[0]!, { name: 'Cove', preset: 'cove', rot: 0, params: { ...(opts.below != null ? { below: opts.below } : {}), ...opts.params } });
  setPath(p, o.id, defs, pts, true);
  return [o];
}

/** Re-anchor an object so its centre is at `at`, clearing measured offsets. */
export function moveObject(p: Project, obj: Id, at: Pt) {
  const o = p.objects.find((x) => x.id === obj);
  if (!o) return;
  if (o.path?.pts.length) { // a line moves whole
    const c = pathCentre(o.path.pts), dx = Math.round(at.x - c.x), dy = Math.round(at.y - c.y);
    o.path = { ...o.path, pts: o.path.pts.map((q) => ({ x: q.x + dx, y: q.y + dy })) };
    return;
  }
  p.measurements = p.measurements.filter((m) => !(m.target.kind === 'offset' && m.target.id === obj));
  anchorAt(p, o, at, o.anchors[0].ref);
  // dragged furniture that ends within 5 cm of a wall goes flat against it
  if (o.anchors[0].ref === 'edge') for (const a of o.anchors) if (Math.abs(a.estMm) < 50) a.estMm = 0;
}

function anchorAt(p: Project, o: PlacedObject, at: Pt, ref: Anchor['ref']) {
  const v = roomView(p, o.parent), L = layout(v, solve(v, p.settings.toleranceMm));
  // distance from the point to each wall's line, along its inward normal
  const cand = L.walls.map((w) => {
    const d = (at.x - w.start.x) * w.inward.x + (at.y - w.start.y) * w.inward.y;
    // prefer walls the point actually faces (its projection falls on the wall)
    const t = (at.x - w.start.x) * w.dir.x + (at.y - w.start.y) * w.dir.y;
    const off = t < 0 ? -t : t > w.len ? t - w.len : 0;
    return { w, d, score: Math.abs(d) + off * 2 };
  }).sort((a, b) => a.score - b.score);
  const first = cand[0];
  if (!first) throw new Error('room has no walls');
  const second = cand.find((c) => Math.abs(c.w.dir.x * first.w.dir.y - c.w.dir.y * first.w.dir.x) > 0.5) ?? cand[1]!;
  o.anchors = [first, second].map((c) => {
    // an edge anchor measures to the footprint's side nearest the wall
    const reach = ref === 'edge' ? -minAlong(o.snapshot.footprint, o.rot, c.w.inward) : 0;
    return { wall: c.w.id, ref, estMm: Math.round(c.d - reach) };
  }) as [Anchor, Anchor];
}

/** Change parameters or rotation; the plan snapshot is recomputed. */
export function updateObject(p: Project, obj: Id, defs: Registry, patch: { params?: Record<string, ParamValue>; rot?: PlacedObject['rot']; name?: string; preset?: string | null }) {
  const o = p.objects.find((x) => x.id === obj);
  if (!o) return;
  const v0 = roomView(p, o.parent), L0 = layout(v0, solve(v0));
  const before = pose(o, v0, L0);
  if (patch.params) o.params = { ...o.params, ...patch.params };
  if (patch.rot !== undefined && o.path?.pts.length) { // a line turns a quarter about its middle
    const c = pathCentre(o.path.pts);
    o.path = { ...o.path, pts: o.path.pts.map((q) => ({ x: Math.round(c.x - (q.y - c.y)), y: Math.round(c.y + (q.x - c.x)) })) };
  } else if (patch.rot !== undefined) o.rot = patch.rot;
  if (patch.name !== undefined) o.name = patch.name;
  if (patch.preset === null) delete o.preset; else if (patch.preset) o.preset = patch.preset;
  refreshSnapshot(p, o, defs);
  // keep the centre where it was when the size or rotation changes an edge anchor
  if (before && o.anchors[0].ref === 'edge' && (patch.params || patch.rot !== undefined)) moveObject(p, o.id, before.centre);
}

/**
 * Turn an item into a different kind in the same spot (a ceiling light into a pendant, an
 * armchair into a rocking chair). Sizes come from the new kind (or its preset); the light's
 * colour and on/off carry over, and so does a name the user gave it.
 */
export function replaceObject(p: Project, obj: Id, defs: Registry, ref: string, opts: { preset?: string } = {}): PlacedObject | null {
  const o = p.objects.find((x) => x.id === obj);
  if (!o) return null;
  const d = defs.get(ref);
  if (d.abstract) throw new Error(`${d.id} is a base, not an item`);
  const v0 = roomView(p, o.parent), L0 = layout(v0, solve(v0, p.settings.toleranceMm));
  const before = pose(o, v0, L0);
  const oldId = o.def.split('@')[0]!, old = defs.has(oldId) ? defs.get(oldId) : null;
  const usual = (x: typeof d, key?: string) => { const pl = key ? x.presets[key]?.label : undefined; return pl ? (/^\d/.test(pl) ? `${x.name} ${pl}` : pl) : x.name; };
  const named = !old || (o.name !== usual(old, o.preset) && o.name !== old.name);
  const carry: Record<string, ParamValue> = {};
  for (const k of ['lightColor', 'on'] as const) if (k in o.params && d.params[k]?.type === old?.params[k]?.type) carry[k] = o.params[k]!;
  o.def = `${d.id}@${d.version}`;
  o.params = { ...defaults(d), ...carry, ...(opts.preset ? d.presets[opts.preset]?.params : {}) };
  if (!d.tags.includes('strip')) delete o.path;
  if (opts.preset) o.preset = opts.preset; else delete o.preset;
  if (!named) o.name = usual(d, opts.preset);
  const rs = d.mount?.rotations ?? [0];
  if (!rs.includes(o.rot)) o.rot = (rs[0] ?? 0) as PlacedObject['rot'];
  refreshSnapshot(p, o, defs);
  const ref2 = d.mount?.anchor ?? 'centre';
  if (before && (ref2 !== o.anchors[0].ref || ref2 === 'edge')) {
    p.measurements = p.measurements.filter((m) => !(m.target.kind === 'offset' && m.target.id === obj));
    anchorAt(p, o, before.centre, ref2);
  }
  return o;
}

export function refreshSnapshot(p: Project, o: PlacedObject, defs: Registry) {
  if (!defs.has(o.def.split('@')[0]!)) return; // 2D-complete: keep the stored snapshot
  if (o.path?.pts.length) o.params = { ...o.params, length: Math.round(pathLength(o.path.pts, o.path.closed)) };
  o.snapshot = snapshot(defs.get(o.def), o.params, { ceilingMm: ceilingOf(p, o.parent) }, o.name);
  if (o.path?.pts.length) { // a line's footprint: the box around its points
    const xs = o.path.pts.map((q) => q.x), ys = o.path.pts.map((q) => q.y), t = Number(o.params.width ?? 17);
    o.snapshot.footprint = { rect: { w: Math.max(t, Math.max(...xs) - Math.min(...xs)), d: Math.max(t, Math.max(...ys) - Math.min(...ys)) } };
  }
}

export function removeObject(p: Project, obj: Id) {
  p.objects = p.objects.filter((o) => o.id !== obj);
  p.measurements = p.measurements.filter((m) => !(m.target.kind === 'offset' && m.target.id === obj));
}

/**
 * The walls an end-to-end reading through `wall` would span: neighbours along the outline
 * that run the same way, across any detours that come back to the same line (a nook, a
 * pillar box). Null when there is nothing to span beyond the wall itself.
 */
export function runThrough(p: Project, room: Id, wall: Id): Id[] | null {
  const v = roomView(p, room), L = layout(v, solve(v, p.settings.toleranceMm));
  const ws = L.walls, n = ws.length, i0 = ws.findIndex((w) => w.id === wall);
  if (i0 < 0) return null;
  const d = ws[i0]!.dir, nrm = ws[i0]!.inward;
  const same = (w: (typeof ws)[number]) => w.dir.x === d.x && w.dir.y === d.y;
  const walk = (step: 1 | -1) => {
    // collect same-direction walls; accept them only once the outline is back on the line
    let off = 0, cand: Id[] = [], ok: Id[] = [];
    for (let k = 1; k < n; k++) {
      const w = ws[(i0 + step * k + n) % n]!;
      if (w.dir.x === -d.x && w.dir.y === -d.y) break; // turned back: a corner, not a detour
      if (same(w)) { cand = [...cand, w.id]; if (Math.abs(off) < 1) ok = cand; continue; }
      off += (w.dir.x * nrm.x + w.dir.y * nrm.y) * w.len;
    }
    return ok;
  };
  const all = [...walk(-1).reverse(), wall, ...walk(1)];
  return all.length < 2 ? null : all;
}

/* ---------- snapshots: saved arrangements of a room's items ---------- */

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** Save the room's items as they are now. */
export function saveSnapshot(p: Project, room: Id, name: string, now = new Date()): Snapshot {
  const v = roomView(p, room), L = layout(v, solve(v, p.settings.toleranceMm));
  const objects = p.objects.filter((o) => o.parent === room);
  const kept = new Set(objects.map((o) => o.id));
  const centres: Snapshot['centres'] = {};
  for (const o of objects) { const ps = pose(o, v, L); if (ps) centres[o.id] = { x: Math.round(ps.centre.x), y: Math.round(ps.centre.y) }; }
  const mine = (p.snapshots ?? []).filter((s) => s.parent === room);
  const s: Snapshot = {
    id: ids(), parent: room, order: keyBetween(lastOrder(mine), undefined), name, at: now.toISOString(),
    objects: copy(objects),
    offsets: copy(p.measurements.filter((m) => m.target.kind === 'offset' && kept.has(m.target.id))),
    centres,
  };
  (p.snapshots ??= []).push(s);
  return s;
}

/**
 * Put the room's items back as they were in a snapshot: today's items and their distances
 * go, the saved ones return with their own ids. An item anchored to a wall that no longer
 * exists is placed where it was saved, against today's walls.
 */
export function restoreSnapshot(p: Project, snap: Id): number {
  const s = p.snapshots?.find((x) => x.id === snap);
  if (!s) return 0;
  const room = s.parent;
  const gone = new Set(p.objects.filter((o) => o.parent === room).map((o) => o.id));
  p.objects = p.objects.filter((o) => o.parent !== room);
  p.measurements = p.measurements.filter((m) => !(m.target.kind === 'offset' && gone.has(m.target.id)));
  const walls = new Set(p.walls.filter((w) => w.parent === room).map((w) => w.id));
  for (const o of copy(s.objects)) {
    p.objects.push(o);
    if (o.anchors.every((a) => walls.has(a.wall))) continue;
    const c = s.centres[o.id];
    if (c) moveObject(p, o.id, c);
  }
  // measured distances come back for items whose walls are all still there
  const intact = new Set(s.objects.filter((o) => o.anchors.every((a) => walls.has(a.wall))).map((o) => o.id));
  for (const m of copy(s.offsets)) if (m.target.kind === 'offset' && intact.has(m.target.id)) p.measurements.push(m);
  return s.objects.length;
}

export function removeSnapshot(p: Project, snap: Id) {
  if (p.snapshots) p.snapshots = p.snapshots.filter((s) => s.id !== snap);
}

/** A copy of an item, `offset` mm across and down from it (measured distances aren't copied). */
export function duplicateObject(p: Project, obj: Id, offset: Pt = { x: 300, y: 300 }): PlacedObject | null {
  const o = p.objects.find((x) => x.id === obj);
  if (!o) return null;
  const v = roomView(p, o.parent), L = layout(v, solve(v, p.settings.toleranceMm));
  const ps = pose(o, v, L);
  const siblings = p.objects.filter((x) => x.parent === o.parent);
  const copy: PlacedObject = { ...JSON.parse(JSON.stringify(o)), id: ids(), order: keyBetween(lastOrder(siblings), undefined), name: `${o.name} (copy)` };
  p.objects.push(copy);
  if (ps) moveObject(p, copy.id, { x: ps.centre.x + offset.x, y: ps.centre.y + offset.y });
  return copy;
}
