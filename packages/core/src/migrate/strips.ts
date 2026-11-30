import type { PlacedObject, Project } from '../schema/types.js';
import { roomView } from '../model/index.js';
import { layout, pose, type Pt } from '../model/geometry.js';
import { solve } from '../solver/index.js';
import { refreshSnapshot } from '../edit/index.js';
import type { Registry } from '../defs/index.js';

/*
 * LED strips used to be boxes, one per wall. They are lines now: each old strip becomes a line
 * of two points, and strips that meet end to end (cove lighting) join into one line, closed
 * when it comes back round to where it started. Returns how many strips changed.
 */
const NEAR = 60;
const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) <= NEAR;

export function mergeStrips(p: Project, defs: Registry): number {
  let changed = 0;
  for (const room of p.rooms) {
    const strips = p.objects.filter((o) => o.parent === room.id && o.def.startsWith('light.strip@'));
    if (!strips.length) continue;
    const v = roomView(p, room.id), L = layout(v, solve(v, p.settings.toleranceMm));
    for (const o of strips) {
      if (o.path?.pts.length) continue;
      const ps = pose(o, v, L);
      if (!ps) continue;
      const half = Number(o.params.length ?? 1000) / 2, a = (ps.rot * Math.PI) / 180;
      const dx = Math.round(Math.cos(a) * half), dy = Math.round(Math.sin(a) * half);
      const c = { x: Math.round(ps.centre.x), y: Math.round(ps.centre.y) };
      o.path = { pts: [{ x: c.x - dx, y: c.y - dy }, { x: c.x + dx, y: c.y + dy }] };
      o.rot = 0;
      changed++;
    }
    // join open lines that meet end to end
    const open = (o: PlacedObject) => !!o.path && !o.path.closed;
    for (let guard = 0; guard < 200; guard++) {
      const live = p.objects.filter((o) => o.parent === room.id && o.def.startsWith('light.strip@') && open(o));
      let joined = false;
      for (const a of live) {
        for (const b of live) {
          if (a === b) continue;
          const A = a.path!.pts, B = b.path!.pts;
          let pts: Pt[] | null = null;
          if (near(A.at(-1)!, B[0]!)) pts = [...A, ...B.slice(1)];
          else if (near(A.at(-1)!, B.at(-1)!)) pts = [...A, ...[...B].reverse().slice(1)];
          if (!pts) continue;
          a.path = { pts };
          if (/^Cove\b/.test(a.name) && /^Cove\b/.test(b.name)) a.name = 'Cove';
          p.objects = p.objects.filter((o) => o !== b);
          p.measurements = p.measurements.filter((m) => !('id' in m.target && m.target.id === b.id));
          joined = true; changed++;
          break;
        }
        if (joined) break;
      }
      if (!joined) break;
    }
    for (const o of p.objects) {
      if (o.parent !== room.id || !o.def.startsWith('light.strip@') || !o.path) continue;
      const q = o.path.pts;
      if (!o.path.closed && q.length > 3 && near(q[0]!, q.at(-1)!)) o.path = { pts: q.slice(0, -1), closed: true };
      refreshSnapshot(p, o, defs);
    }
  }
  return changed;
}
