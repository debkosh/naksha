import type { Id } from '../util/ids.js';
import type { Project } from '../schema/types.js';
import { roomView } from '../model/index.js';
import { layout, pose, toWorld, type Pt, type WorldShape } from '../model/geometry.js';
import { solve } from '../solver/index.js';

/*
 * Rules are data. Phase 0 has one kind, `clearance`: every subject zone must stay at
 * least `minMm` clear of every other zone. Rules read only object snapshots, so they
 * work on devices that lack the definitions.
 */

export interface Selector { tag: string; zone: string; }

export interface ClearanceRule {
  id: string;
  kind: 'clearance';
  name: string;
  subject: Selector;
  other: Selector;
  minMm: number;
  /** Where the default came from. These are not building-code values. */
  source: string;
  /** {subject} {other} {gap} {min} are filled in. */
  message: string;
}

export type Rule = ClearanceRule;

export interface Finding {
  rule: string;
  room: Id;
  subject: Id;
  other: Id;
  /** Clear distance between the two zones; negative when they overlap. */
  gapMm: number;
  minMm: number;
  ok: boolean;
  /** The two closest points, for drawing. */
  from: Pt;
  to: Pt;
  message: string;
}

const sub = (a: Pt, b: Pt) => ({ x: a.x - b.x, y: a.y - b.y });
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function closestOnSeg(p: Pt, a: Pt, b: Pt): Pt {
  const ab = sub(b, a), l2 = ab.x * ab.x + ab.y * ab.y;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / l2)) : 0;
  return { x: a.x + ab.x * t, y: a.y + ab.y * t };
}

function insidePoly(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** Points that describe a shape's boundary (for circles: the centre, with radius). */
function parts(s: WorldShape): { pts: Pt[]; r: number; poly?: Pt[] } {
  if (s.kind === 'circle') return { pts: [s.c], r: s.r };
  if (s.kind === 'poly') return { pts: s.pts, r: 0, poly: s.pts };
  return { pts: s.pts, r: 0 };
}

/** Clear distance between two shapes and the closest pair of points. */
export function gap(a: WorldShape, b: WorldShape): { d: number; from: Pt; to: Pt } {
  const A = parts(a), B = parts(b);
  let best = { d: Infinity, from: A.pts[0]!, to: B.pts[0]! };
  const consider = (p: Pt, q: Pt, extra: number) => {
    const d = dist(p, q) - extra;
    if (d < best.d) best = { d, from: p, to: q };
  };
  const edges = (poly: Pt[]) => poly.map((p, i) => [p, poly[(i + 1) % poly.length]!] as const);
  for (const p of A.pts) {
    if (B.poly) { for (const [u, v] of edges(B.poly)) consider(p, closestOnSeg(p, u, v), A.r); if (insidePoly(p, B.poly)) best.d = Math.min(best.d, -A.r); }
    else for (const q of B.pts) consider(p, q, A.r + B.r);
  }
  if (A.poly) for (const q of B.pts) {
    for (const [u, v] of edges(A.poly)) consider(closestOnSeg(q, u, v), q, B.r);
    if (insidePoly(q, A.poly)) best.d = Math.min(best.d, -B.r);
  }
  return best;
}

const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m);

/** Run clearance rules over every room. Distances are rounded to whole mm. */
export function check(p: Project, rules: Rule[], toleranceMm = p.settings.toleranceMm): Finding[] {
  const out: Finding[] = [];
  for (const room of p.rooms) {
    const v = roomView(p, room.id);
    const L = layout(v, solve(v, toleranceMm));
    const placed = v.objects.flatMap((o) => { const ps = pose(o, v, L); return ps ? [{ o, ps }] : []; });
    for (const r of rules) {
      const subs = placed.filter((x) => x.o.snapshot.tags.includes(r.subject.tag) && x.o.snapshot.zones[r.subject.zone]);
      const oth = placed.filter((x) => x.o.snapshot.tags.includes(r.other.tag) && x.o.snapshot.zones[r.other.zone]);
      for (const s of subs) for (const t of oth) {
        if (s.o.id === t.o.id) continue;
        const g = gap(toWorld(s.o.snapshot.zones[r.subject.zone]!, s.ps), toWorld(t.o.snapshot.zones[r.other.zone]!, t.ps));
        const gapMm = Math.round(g.d), ok = gapMm >= r.minMm;
        out.push({
          rule: r.id, room: room.id, subject: s.o.id, other: t.o.id, gapMm, minMm: r.minMm, ok, from: g.from, to: g.to,
          message: fill(r.message, { subject: s.o.name, other: t.o.name, gap: String(gapMm), min: String(r.minMm) }),
        });
      }
    }
  }
  return out;
}
