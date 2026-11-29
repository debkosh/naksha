import { keyBetween, uuidv7, type Id } from '../util/ids.js';
import type { Measurement, Project, Segment, Wall } from '../schema/types.js';
import { roomView } from '../model/index.js';
import { layout, type Pt } from '../model/geometry.js';
import { solve } from '../solver/index.js';

/*
 * A nook (recess) is part of the room's outline: three walls going in, across and back out,
 * with the wall it sat in split around it. Older data (Room Sketch, early naksha) stored it as
 * a wall piece; this turns each such piece into walls, keeping every reading:
 *   - the nook's width becomes the back wall's length, its depth the two side walls';
 *   - pieces after the nook move to the new wall past it;
 *   - an end-to-end reading of the old wall becomes a "run": the straight walls on that
 *     line add up to it.
 * Wall ids are kept for the part before the nook, so items anchored to it don't move.
 */

type LegacySegment = Omit<Segment, 'kind'> & { kind: string; depthMm?: number };

const dirOf = (v: Pt) => ((Math.round((Math.atan2(v.y, v.x) * 180) / Math.PI) % 360) + 360) % 360;

export function unfoldNooks(p: Project, newId: () => Id = () => uuidv7()): number {
  let done = 0;
  for (const room of p.rooms) {
    for (let guard = 0; guard < 50; guard++) {
      const v = roomView(p, room.id);
      const W = v.walls.find((w) => (v.segments.get(w.id) ?? []).some((s) => (s as unknown as LegacySegment).kind === 'nook'));
      if (!W) break;
      unfoldOne(p, room.id, W, newId);
      done++;
    }
  }
  return done;
}

function unfoldOne(p: Project, roomId: Id, W: Wall, newId: () => Id) {
  const v = roomView(p, roomId), s = solve(v, p.settings.toleranceMm), L = layout(v, s);
  const geo = L.byId.get(W.id)!;
  const segs = (v.segments.get(W.id) ?? []) as unknown as LegacySegment[];
  const k = segs.findIndex((x) => x.kind === 'nook');
  const nook = segs[k]!, before = segs.slice(0, k), after = segs.slice(k + 1);

  // piece lengths as the plan draws them: known ones, the rest share what's left
  const vals = segs.map((x) => s.values.get(x.id)?.mm ?? null);
  const known = vals.reduce<number>((a, x) => a + (x && x > 0 ? x : 0), 0);
  const unk = vals.filter((x) => !(x && x > 0)).length;
  const share = unk ? Math.max(geo.len - known, 0) / unk : 0;
  const len = (i: number) => (vals[i] && vals[i]! > 0 ? vals[i]! : share);
  const sum = (a: number, b: number) => { let t = 0; for (let i = a; i < b; i++) t += len(i); return t; };
  const r = geo.len > 0 ? W.sketchLen / geo.len : 1;
  const depth = nook.depthMm ?? 750;
  const inward = geo.inward, outward = { x: -inward.x, y: -inward.y };

  const roomWalls = p.walls.filter((w) => w.parent === roomId).map((w) => w.order).sort();
  const next = roomWalls.find((o) => o > W.order);
  let prev = W.order;
  const wall = (dir: number, sketchLen: number): Wall => {
    prev = keyBetween(prev, next);
    const w: Wall = { id: newId(), parent: roomId, order: prev, dir, sketchLen: Math.round(sketchLen * 10) / 10 };
    p.walls.push(w);
    return w;
  };

  const nookReadings = p.measurements.filter((m) => m.target.kind === 'segment' && m.target.id === nook.id);
  // taken before any new reading lands on W (W may become the wall going in)
  const wallReadings = p.measurements.filter((m) => m.target.kind === 'wall' && m.target.id === W.id);
  const stamp = nookReadings[0] ?? p.measurements.find((m) => m.target.kind === 'wall' && m.target.id === W.id);
  const reading = (wallId: Id, valueMm: number, from?: Measurement): Measurement => ({
    id: newId(), target: { kind: 'wall', id: wallId }, valueMm,
    source: from?.source ?? stamp?.source ?? 'imported', at: from?.at ?? stamp?.at ?? new Date().toISOString(),
  });

  // the part before the nook keeps W's id (anchored items stay put); a nook right at the
  // start corner has no part before it, so W itself becomes the wall going in
  const along = dirOf(geo.dir);
  const keep: Wall = W;
  let inWall: Wall;
  if (before.length) { W.sketchLen = Math.round(sum(0, k) * r * 10) / 10; inWall = wall(dirOf(outward), depth * r); }
  else { W.dir = dirOf(outward); W.sketchLen = Math.round(depth * r * 10) / 10; inWall = W; }
  const back = wall(along, len(k) * r);
  const outWall = wall(dirOf(inward), depth * r);
  const rest = after.length ? wall(along, sum(k + 1, segs.length) * r) : null;

  // readings: width → back wall, depth → both side walls
  for (const m of nookReadings) p.measurements.push(reading(back.id, m.valueMm, m));
  if (nook.depthMm != null || nookReadings.length) {
    p.measurements.push(reading(inWall.id, depth));
    p.measurements.push(reading(outWall.id, depth));
  }
  p.measurements = p.measurements.filter((m) => !(m.target.kind === 'segment' && m.target.id === nook.id));

  // W's own end-to-end reading becomes a run over the straight walls on its line
  if (wallReadings.length) {
    const line = [...(before.length ? [W.id] : []), back.id, ...(rest ? [rest.id] : [])];
    p.measurements = p.measurements.filter((m) => !wallReadings.includes(m));
    for (const m of wallReadings) p.measurements.push({ ...m, id: newId(), target: { kind: 'run', walls: line } });
  }

  // pieces after the nook move to the new wall; the nook piece goes
  for (const a of after) { const sg = p.segments.find((x) => x.id === a.id); if (sg) sg.parent = rest!.id; }
  p.segments = p.segments.filter((x) => x.id !== nook.id);

  // items anchored to W when W turned into the side wall: re-anchor to the line they measured from
  if (!before.length) {
    const target = rest ?? back, shift = rest ? 0 : depth;
    for (const o of p.objects) o.anchors.forEach((a, i) => {
      if (a.wall !== W.id) return;
      a.wall = target.id; a.estMm += shift;
      for (const m of p.measurements) if (m.target.kind === 'offset' && m.target.id === o.id && m.target.anchor === i) m.valueMm += shift;
    });
  }

  // a wall left with a single plain piece doesn't need it: the piece's reading is the wall's
  for (const w of [keep, rest]) {
    if (!w) continue;
    const mine = p.segments.filter((x) => x.parent === w.id);
    if (mine.length !== 1 || mine[0]!.kind !== 'wall') continue;
    const only = mine[0]!;
    for (const m of p.measurements) if (m.target.kind === 'segment' && m.target.id === only.id) m.target = { kind: 'wall', id: w.id };
    p.segments = p.segments.filter((x) => x.id !== only.id);
  }
}
