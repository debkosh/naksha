import type { Id } from '../util/ids.js';
import type { Mm } from '../units/index.js';
import { targetKey, type RoomView } from '../model/index.js';

/*
 * Pass 1 of the solver: propagate. Each wall length and each segment length is a
 * variable. Equations:
 *   closure  Σ len·cos(dir) = 0  and  Σ len·sin(dir) = 0
 *   segments wall = Σ its segments
 * Repeatedly solve any equation with exactly one unknown; then check the rest.
 * Pass 2 (weighted least squares, naming the likely wrong reading) is v1.1.
 */

export type Source = 'entered' | 'calculated' | 'unknown';

export interface Value { mm: Mm | null; source: Source; }

export type Issue =
  | { code: 'closure'; axis: 'x' | 'y'; residualMm: Mm; walls: Id[] }
  | { code: 'segments'; wall: Id; segmentsMm: Mm; wallMm: Mm }
  | { code: 'negative'; wall: Id; segment?: Id; mm: Mm }
  /** An end-to-end reading across several walls disagrees with them. */
  | { code: 'run'; walls: Id[]; runMm: Mm; wallsMm: Mm };

export interface Solution {
  /** Keyed by wall or segment id. */
  values: Map<Id, Value>;
  issues: Issue[];
  /** Walls involved in an issue. */
  bad: Set<Id>;
}

interface Term { v: Id; c: number; }
/** Σ c·v = k */
interface Eq { kind: 'closure-x' | 'closure-y' | 'segments' | 'run'; wall?: Id; terms: Term[]; k: number; }

/** cos/sin that are exact at multiples of 90°. */
export function unitDir(deg: number): { x: number; y: number } {
  const d = ((deg % 360) + 360) % 360;
  if (d === 0) return { x: 1, y: 0 };
  if (d === 90) return { x: 0, y: 1 };
  if (d === 180) return { x: -1, y: 0 };
  if (d === 270) return { x: 0, y: -1 };
  const r = (d * Math.PI) / 180;
  return { x: Math.cos(r), y: Math.sin(r) };
}

export function solve(v: RoomView, toleranceMm = 5): Solution {
  const known = new Map<Id, number>(), calc = new Map<Id, number>();
  for (const w of v.walls) {
    const m = v.readings.get(targetKey({ kind: 'wall', id: w.id }));
    if (m) known.set(w.id, m.valueMm);
    for (const s of v.segments.get(w.id) ?? []) {
      const sm = v.readings.get(targetKey({ kind: 'segment', id: s.id }));
      if (sm) known.set(s.id, sm.valueMm);
    }
  }
  const get = (id: Id) => known.get(id) ?? calc.get(id);

  const eqs: Eq[] = [{ kind: 'closure-x', terms: [], k: 0 }, { kind: 'closure-y', terms: [], k: 0 }];
  for (const w of v.walls) {
    const d = unitDir(w.dir);
    if (d.x) eqs[0]!.terms.push({ v: w.id, c: d.x });
    if (d.y) eqs[1]!.terms.push({ v: w.id, c: d.y });
    const segs = v.segments.get(w.id) ?? [];
    if (segs.length) eqs.push({ kind: 'segments', wall: w.id, terms: [{ v: w.id, c: 1 }, ...segs.map((s) => ({ v: s.id, c: -1 }))], k: 0 });
  }
  // end-to-end readings over walls of this room
  const mine = new Set(v.walls.map((w) => w.id));
  for (const m of v.readings.values()) {
    if (m.target.kind !== 'run' || !m.target.walls.length || !m.target.walls.every((w) => mine.has(w))) continue;
    eqs.push({ kind: 'run', terms: m.target.walls.map((w) => ({ v: w, c: 1 })), k: m.valueMm });
  }

  for (let changed = true; changed;) {
    changed = false;
    for (const e of eqs) {
      const un = e.terms.filter((t) => get(t.v) === undefined);
      if (un.length !== 1) continue;
      const u = un[0]!;
      const rest = e.terms.reduce((a, t) => (t === u ? a : a + t.c * get(t.v)!), 0);
      calc.set(u.v, Math.round((e.k - rest) / u.c));
      changed = true;
    }
  }

  const issues: Issue[] = [], bad = new Set<Id>();
  for (const e of eqs) {
    if (e.terms.some((t) => get(t.v) === undefined)) continue;
    const res = e.terms.reduce((a, t) => a + t.c * get(t.v)!, 0) - e.k;
    if (Math.abs(res) <= toleranceMm) continue;
    if (e.kind === 'run') {
      const walls = e.terms.map((t) => t.v);
      issues.push({ code: 'run', walls, runMm: e.k, wallsMm: Math.round(e.k + res) });
      walls.forEach((w) => bad.add(w));
    } else if (e.kind === 'segments') {
      const wallMm = get(e.wall!)!;
      issues.push({ code: 'segments', wall: e.wall!, wallMm, segmentsMm: Math.round(wallMm - res) });
      bad.add(e.wall!);
    } else {
      const walls = e.terms.map((t) => t.v);
      issues.push({ code: 'closure', axis: e.kind === 'closure-x' ? 'x' : 'y', residualMm: Math.round(res), walls });
      walls.forEach((w) => bad.add(w));
    }
  }
  const wallOf = new Map<Id, Id>();
  for (const [w, segs] of v.segments) for (const s of segs) wallOf.set(s.id, w);
  for (const [id, mm] of calc) {
    if (mm >= 0) continue;
    const wall = wallOf.get(id);
    issues.push(wall ? { code: 'negative', wall, segment: id, mm } : { code: 'negative', wall: id, mm });
    bad.add(wall ?? id);
  }

  const values = new Map<Id, Value>();
  const put = (id: Id) => {
    const k = known.get(id), c = calc.get(id);
    values.set(id, k !== undefined ? { mm: k, source: 'entered' } : c !== undefined ? { mm: c, source: 'calculated' } : { mm: null, source: 'unknown' });
  };
  for (const w of v.walls) { put(w.id); (v.segments.get(w.id) ?? []).forEach((s) => put(s.id)); }
  return { values, issues, bad };
}
