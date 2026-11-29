import { formatLength, minAlong, pose, toWorld, targetKey, type Finding, type Layout, type PlacedObject, type Pt, type RoomView, type Segment, type Solution, type Unit, type WorldShape } from '@debkosh/naksha-core';

/* Everything the plan draws, in room mm. The SVG component only maps these to elements. */

export type Tone = 'entered' | 'calculated' | 'unknown' | 'bad' | 'estimated';

export interface WallPiece { a: Pt; b: Pt; kind: Segment['kind'] | 'whole'; seg?: Segment; label: string; tone: Tone; }
export interface WallDraw { id: string; i: number; a: Pt; b: Pt; inward: Pt; label: string; tone: Tone; pieces: WallPiece[]; corner: string; }
export interface ObjDraw { o: PlacedObject; centre: Pt; foot: WorldShape; zones: { name: string; shape: WorldShape }[]; dims: { from: Pt; to: Pt; text: string; measured: boolean }[]; bad: boolean; }

const fmt = (mm: number | null | undefined, u: Unit) => (mm == null ? '?' : formatLength(mm, u));

export function planModel(v: RoomView, s: Solution, L: Layout, u: Unit, findings: Finding[]) {
  const n = L.walls.length;
  const walls: WallDraw[] = L.walls.map((w, i) => {
    const val = s.values.get(w.id);
    const bad = s.bad.has(w.id);
    const tone: Tone = bad ? 'bad' : val?.source === 'entered' ? 'entered' : val?.source === 'calculated' ? 'calculated' : 'estimated';
    const segs = v.segments.get(w.id) ?? [];
    const pieces: WallPiece[] = [];
    if (!segs.length) pieces.push({ a: w.start, b: w.end, kind: 'whole', label: '', tone });
    else {
      const vals = segs.map((sg) => s.values.get(sg.id));
      const known = vals.reduce((a, x) => a + (x?.mm && x.mm > 0 ? x.mm : 0), 0);
      const unknown = vals.filter((x) => !(x?.mm && x.mm > 0)).length;
      const each = unknown ? Math.max(w.len - known, 0) / unknown : 0;
      let t = 0;
      segs.forEach((sg, k) => {
        const x = vals[k];
        const len = x?.mm && x.mm > 0 ? x.mm : each;
        const at = (d: number) => ({ x: w.start.x + w.dir.x * Math.min(d, w.len), y: w.start.y + w.dir.y * Math.min(d, w.len) });
        pieces.push({ a: at(t), b: at(t + len), kind: sg.kind, seg: sg, label: fmt(x?.mm, u), tone: bad && (x?.mm ?? 0) < 0 ? 'bad' : x?.source === 'entered' ? 'entered' : x?.source === 'calculated' ? 'calculated' : 'unknown' });
        t += len;
      });
    }
    return { id: w.id, i, a: w.start, b: w.end, inward: w.inward, label: val?.mm != null ? fmt(val.mm, u) : `≈${fmt(w.len, u)}`, tone, pieces, corner: cornerOf(i) };
  });

  const badObj = new Set(findings.filter((f) => !f.ok).flatMap((f) => [f.subject, f.other]));
  const objects: ObjDraw[] = [];
  for (const o of v.objects) {
    const ps = pose(o, v, L);
    if (!ps) continue;
    const dims = o.anchors.map((a, i) => {
      const w = L.byId.get(a.wall);
      if (!w) return null;
      const m = v.readings.get(targetKey({ kind: 'offset', id: o.id, anchor: i as 0 | 1 }));
      const d = m ? m.valueMm : a.estMm;
      // from the wall to the measured point (centre, or the near edge)
      const reach = a.ref === 'edge' ? -minAlong(o.snapshot.footprint, o.rot, w.inward) : 0;
      const to = { x: ps.centre.x - w.inward.x * reach, y: ps.centre.y - w.inward.y * reach };
      const from = { x: to.x - w.inward.x * d, y: to.y - w.inward.y * d };
      return { from, to, text: (m ? '' : '≈') + fmt(d, u), measured: !!m };
    }).filter((x): x is NonNullable<typeof x> => !!x);
    objects.push({
      o, centre: ps.centre, foot: toWorld(o.snapshot.footprint, ps),
      zones: Object.entries(o.snapshot.zones).map(([name, z]) => ({ name, shape: toWorld(z, ps) })),
      dims, bad: badObj.has(o.id),
    });
  }
  // furniture under ceiling items, so a fan or pendant over a table stays visible and tappable
  const layer = (d: ObjDraw) => (d.o.layer ?? (d.o.snapshot.tags.includes('furniture') ? 0 : 1)) * 1e6 + d.o.snapshot.elevMm;
  objects.sort((a, b) => layer(a) - layer(b));
  const xs = L.walls.flatMap((w) => [w.start.x, w.end.x]), ys = L.walls.flatMap((w) => [w.start.y, w.end.y]);
  const bounds = { x0: Math.min(...xs, 0), y0: Math.min(...ys, 0), x1: Math.max(...xs, 1), y1: Math.max(...ys, 1) };
  return { walls, objects, bounds, gap: L.gapMm > 1 ? { a: L.walls[n - 1]!.end, b: L.walls[0]!.start } : null };
}

export function cornerOf(i: number) {
  const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return i < 26 ? a[i]! : a[i % 26]! + Math.floor(i / 26);
}

export function polyPath(pts: Pt[]) { return pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('') + 'Z'; }
