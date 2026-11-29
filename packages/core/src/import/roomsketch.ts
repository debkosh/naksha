import { keysFor, uuidv7, type Id, type IdFactory } from '../util/ids.js';
import { toMm } from '../units/index.js';
import { FORMAT, type Anchor, type Measurement, type ParamValue, type PlacedObject, type Project, type Room, type Segment, type SegmentKind, type Wall } from '../schema/types.js';
import { snapshot, type Registry } from '../defs/index.js';
import { arrangeLevel } from '../edit/index.js';
import { unfoldNooks } from '../migrate/nooks.js';

/*
 * Room Sketch v1 (the single-file prototype) → naksha/1.
 * Room Sketch stored lengths in cm (decimals allowed), walls by index, and anchored
 * fixtures to a corner index plus a world-axis sign. Here every record gets an id,
 * lengths become whole mm, and anchors point at wall ids along the inward normal.
 */

export interface RSPart { t: string; len?: string; h?: string; sill?: string; depth?: string; }
export interface RSWall { len?: string; parts: RSPart[]; }
export interface RSFix { t: string; name?: string; rx: number; dx?: string; ex: number; sx: number; ry: number; dy?: string; ey: number; sy: number; size?: string; len?: string; gap?: string; hgt?: string; rot?: number; }
export interface RSFurn extends Omit<RSFix, 't'> { p: string; w: number; d: number; h?: number; z?: string | number; }
export interface RSRoom { name: string; segs: { o: 'H' | 'V'; v: number }[]; walls: RSWall[]; fix?: RSFix[]; furn?: RSFurn[]; ceil?: string; }
export interface RSFile { app: 'roomsketch'; v: 1; rooms: RSRoom[]; }

const num = (s: unknown): number | null => {
  if (s === undefined || s === null || s === '') return null;
  const x = typeof s === 'number' ? s : parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(x) ? x : null;
};
const cm = (s: unknown) => { const x = num(s); return x === null ? null : toMm(x * 10); };

/** Room Sketch piece types. `nook` is unfolded into outline walls after import. */
const PART: Record<string, { kind: SegmentKind | 'nook'; swing?: 'in' | 'out' }> = {
  wall: { kind: 'wall' }, door: { kind: 'door', swing: 'in' }, doorout: { kind: 'door', swing: 'out' },
  door2: { kind: 'door2', swing: 'in' }, door2out: { kind: 'door2', swing: 'out' },
  window: { kind: 'window' }, open: { kind: 'opening' }, nook: { kind: 'nook' },
};

/** Prototype furniture defaults: [w, d, h, z] in cm. */
const FP: Record<string, [number, number, number, number]> = {
  table: [152.4, 121.9, 75, 0], tv: [180, 40, 45, 0], sofa: [210, 90, 85, 0], bench: [135, 40.6, 45, 0], bed: [200, 180, 50, 0],
  chair: [45, 45, 90, 0], cabinet: [90, 45, 90, 0], wallcab: [90, 35, 60, 150], pooja: [55.9, 40.6, 76, 0], fridge: [91, 72, 178, 0], box: [100, 50, 75, 0],
};

/** Sketch corners: corner i is where wall i starts. */
function corners(segs: RSRoom['segs']) {
  const n = segs.length;
  return segs.map((c, i) => { const p = segs[(i - 1 + n) % n]!; return c.o === 'H' ? { x: p.v, y: c.v } : { x: c.v, y: p.v }; });
}

export interface ImportOptions { ids?: IdFactory; at?: string; projectName?: string; ceilingDefaultMm?: number; }

export function importRoomSketch(file: RSFile, defs: Registry, opt: ImportOptions = {}): Project {
  if (file?.app !== 'roomsketch' || file.v !== 1 || !Array.isArray(file.rooms)) throw new Error('not a Room Sketch v1 file');
  const id = opt.ids ?? (() => uuidv7());
  const at = opt.at ?? new Date().toISOString();
  const levelId = id();
  const p: Project = {
    format: FORMAT, id: id(), name: opt.projectName ?? 'Home',
    settings: { unit: 'cm', toleranceMm: 5, wallThicknessMm: 150 },
    levels: [{ id: levelId, order: keysFor(1)[0]!, name: 'Ground' }],
    rooms: [], walls: [], segments: [], measurements: [], objects: [],
  };
  const measure = (target: Measurement['target'], valueMm: number | null, note?: string) => {
    if (valueMm === null) return;
    p.measurements.push({ id: id(), target, valueMm, source: 'imported', at, ...(note ? { note } : {}) });
  };
  const roomKeys = keysFor(file.rooms.length);

  file.rooms.forEach((rs, ri) => {
    if (!rs.segs?.length) return; // not drawn yet: nothing to place
    const room: Room = { id: id(), parent: levelId, order: roomKeys[ri]!, name: rs.name || `Room ${ri + 1}`, place: { x: 0, y: 0, rot: 0 } };
    p.rooms.push(room);
    const C = corners(rs.segs), n = C.length;
    const wallKeys = keysFor(n);
    let area = 0;
    for (let i = 0; i < n; i++) { const a = C[i]!, b = C[(i + 1) % n]!; area += a.x * b.y - b.x * a.y; }
    const sg = area >= 0 ? 1 : -1;
    const walls: (Wall & { inward: { x: number; y: number } })[] = C.map((a, i) => {
      const b = C[(i + 1) % n]!, dx = b.x - a.x, dy = b.y - a.y;
      const dir = rs.segs[i]!.o === 'H' ? (dx >= 0 ? 0 : 180) : (dy >= 0 ? 90 : 270);
      const u = dir === 0 ? { x: 1, y: 0 } : dir === 90 ? { x: 0, y: 1 } : dir === 180 ? { x: -1, y: 0 } : { x: 0, y: -1 };
      return { id: id(), parent: room.id, order: wallKeys[i]!, dir, sketchLen: Math.round(Math.hypot(dx, dy) * 10) / 10, inward: { x: -u.y * sg, y: u.x * sg } };
    });
    walls.forEach(({ inward: _i, ...w }) => p.walls.push(w));

    rs.walls.forEach((ws, i) => {
      const w = walls[i];
      if (!w) return;
      measure({ kind: 'wall', id: w.id }, cm(ws.len));
      if ((ws.parts?.length ?? 0) < 2) return; // the prototype ignored a lone part
      const keys = keysFor(ws.parts.length);
      ws.parts.forEach((ps, k) => {
        const m = PART[ps.t] ?? { kind: 'wall' as const };
        const top = cm(ps.h), sill = cm(ps.sill), depth = cm(ps.depth);
        const s = {
          id: id(), parent: w.id, order: keys[k]!, kind: m.kind,
          ...(m.swing ? { swing: m.swing } : {}),
          ...(m.kind === 'door' ? { hinge: 'start' as const } : {}),
          ...(top !== null ? { topMm: top } : {}),
          ...(sill !== null ? { sillMm: sill } : {}),
          ...(depth !== null ? { depthMm: depth } : {}),
        } as Segment;
        p.segments.push(s);
        measure({ kind: 'segment', id: s.id }, cm(ps.len));
      });
    });

    const ceiling = cm(rs.ceil);
    measure({ kind: 'ceiling', id: room.id }, ceiling);
    const ctx = { ceilingMm: ceiling ?? opt.ceilingDefaultMm ?? 2700 };
    const items = [...(rs.fix ?? []).map((f) => ({ f, furn: false as const })), ...(rs.furn ?? []).map((f) => ({ f, furn: true as const }))];
    const objKeys = keysFor(items.length);

    items.forEach(({ f, furn }, j) => {
      const wx = walls[f.rx], wy = walls[f.ry];
      if (!wx || !wy) return;
      let def: string, params: Record<string, ParamValue>, rot: PlacedObject['rot'] = 0, extentX = 0, extentY = 0;
      if (furn) {
        const g = f as RSFurn, d0 = FP[g.p] ?? FP.box!;
        const width = toMm((num(g.w) ?? d0[0]) * 10), depth = toMm((num(g.d) ?? d0[1]) * 10);
        def = 'furniture.box';
        params = { kind: FP[g.p] ? g.p : 'box', width, depth, height: toMm((num(g.h) ?? d0[2]) * 10), elev: toMm((num(g.z) ?? d0[3]) * 10) };
        extentX = width; extentY = depth;
      } else {
        const x = f as RSFix;
        if (x.t === 'fan') { def = 'fan.ceiling'; params = { sweep: cm(x.size) ?? 1200 }; }
        else if (x.t === 'pendant') {
          def = 'pendant.linear';
          params = { length: cm(x.len) ?? 1050, supportGap: cm(x.gap) ?? 550, bottom: cm(x.hgt) ?? 1600 };
          rot = num(x.rot) === 90 ? 90 : 0;
        } else if (x.t === 'light') { def = 'light.ceiling'; params = {}; }
        else { def = 'point.ceiling'; params = {}; }
      }
      const rd = defs.get(def);
      const full = { ...Object.fromEntries(Object.entries(rd.params).map(([k, v]) => [k, v.default])), ...params };
      const oid = id();
      // Distance along the inward normal. Prototype furniture was measured to its near
      // edge and extended in the sign's direction; flip when that points out of the room.
      const anchor = (w: typeof wx, sign: number, est: number, entered: number | null, extent: number, i: 0 | 1): Anchor => {
        const s = sign * (w.inward.x || w.inward.y);
        const conv = (u: number) => (furn ? (s > 0 ? u : -(u + extent)) : s * u);
        if (entered !== null) measure({ kind: 'offset', id: oid, anchor: i }, toMm(conv(entered)));
        return { wall: w.id, ref: furn ? 'edge' : 'centre', estMm: toMm(conv(est)) };
      };
      const ax = anchor(wx, f.sx, (num(f.ex) ?? 0) * 10, num(f.dx) === null ? null : num(f.dx)! * 10, extentX, 0);
      const ay = anchor(wy, f.sy, (num(f.ey) ?? 0) * 10, num(f.dy) === null ? null : num(f.dy)! * 10, extentY, 1);
      const name = f.name || rd.name;
      p.objects.push({ id: oid, parent: room.id, order: objKeys[j]!, name, def: `${rd.id}@${rd.version}`, params: full, rot, anchors: [ax, ay], snapshot: snapshot(rd, full, ctx, name) });
    });
  });
  unfoldNooks(p, id);
  arrangeLevel(p, levelId);
  return p;
}

export type { Id };
