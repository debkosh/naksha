/*
 * Freehand outline → straight walls at 90°. Ported from the Room Sketch prototype:
 * simplify the stroke (Ramer–Douglas–Peucker), snap each piece to horizontal or vertical,
 * merge runs, drop tiny jogs, and start at the corner nearest where the stroke began
 * (corner A = stroke start).
 */

import type { Pt } from '../model/geometry.js';

export type Orient = 'H' | 'V';
/** A straightened outline: each side is horizontal (at y = v) or vertical (at x = v). */
export interface Side { o: Orient; v: number; }

const hyp = (x: number, y: number) => Math.sqrt(x * x + y * y);

function pd(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y, l = hyp(dx, dy);
  if (l < 1e-9) return hyp(p.x - a.x, p.y - a.y);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / l;
}

function rdp(p: Pt[], eps: number): Pt[] {
  if (p.length < 3) return p;
  let dm = 0, ix = 0;
  for (let i = 1; i < p.length - 1; i++) { const d = pd(p[i]!, p[0]!, p[p.length - 1]!); if (d > dm) { dm = d; ix = i; } }
  if (dm > eps) { const a = rdp(p.slice(0, ix + 1), eps), b = rdp(p.slice(ix), eps); return a.slice(0, -1).concat(b); }
  return [p[0]!, p[p.length - 1]!];
}

type W = Side & { w: number };
function mergeCyc(s: W[]): W[] {
  const o: W[] = [];
  const mg = (m: W, x: W) => { const w = m.w + x.w; m.v = (m.v * m.w + x.v * x.w) / w; m.w = w; };
  for (const x of s) { const last = o[o.length - 1]; if (last && last.o === x.o) mg(last, x); else o.push({ ...x }); }
  while (o.length > 1 && o[0]!.o === o[o.length - 1]!.o) mg(o[0]!, o.pop()!);
  return o;
}

/** Corner i is where side i starts. */
export function corners(s: Side[]): Pt[] {
  const n = s.length;
  return s.map((c, i) => { const p = s[(i - 1 + n) % n]!; return c.o === 'H' ? { x: p.v, y: c.v } : { x: c.v, y: p.v }; });
}

/** Straighten a stroke, or null if it doesn't read as a closed orthogonal outline. */
export function straighten(raw: Pt[]): Side[] | null {
  const p: Pt[] = [];
  for (const q of raw) { const l = p[p.length - 1]; if (!l || hyp(q.x - l.x, q.y - l.y) > 2) p.push(q); }
  if (p.length < 8) return null;
  const xs = p.map((q) => q.x), ys = p.map((q) => q.y);
  const M = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (M < 40) return null;
  const s0 = rdp(p.concat([p[0]!]), M * 0.035);
  let s: W[] = [];
  for (let i = 0; i < s0.length - 1; i++) {
    const a = s0[i]!, b = s0[i + 1]!, dx = b.x - a.x, dy = b.y - a.y, w = hyp(dx, dy);
    if (w < 1e-6) continue;
    const o: Orient = Math.abs(dx) >= Math.abs(dy) ? 'H' : 'V';
    s.push({ o, v: o === 'H' ? (a.y + b.y) / 2 : (a.x + b.x) / 2, w });
  }
  s = mergeCyc(s);
  while (s.length > 4) {
    let mi = 0;
    s.forEach((x, i) => { if (x.w < s[mi]!.w) mi = i; });
    if (s[mi]!.w >= M * 0.07) break;
    s.splice(mi, 1);
    s = mergeCyc(s);
  }
  if (s.length < 4 || s.length % 2) return null;
  const C = corners(s), p0 = p[0]!, dd = (c: Pt) => hyp(c.x - p0.x, c.y - p0.y);
  let bi = 0;
  C.forEach((c, i) => { if (dd(c) < dd(C[bi]!)) bi = i; });
  const out = s.slice(bi).concat(s.slice(0, bi)).map((x) => ({ o: x.o, v: Math.round(x.v * 10) / 10 }));
  const C2 = corners(out);
  for (let i = 0; i < out.length; i++) { const a = C2[i]!, b = C2[(i + 1) % out.length]!; if (hyp(b.x - a.x, b.y - a.y) < 3) return null; }
  return out;
}

/** Wall directions (degrees) and sketch lengths for an outline. */
export function sidesToWalls(s: Side[]): { dir: number; sketchLen: number }[] {
  const C = corners(s), n = C.length;
  return C.map((a, i) => {
    const b = C[(i + 1) % n]!, dx = b.x - a.x, dy = b.y - a.y;
    const dir = s[i]!.o === 'H' ? (dx >= 0 ? 0 : 180) : (dy >= 0 ? 90 : 270);
    return { dir, sketchLen: Math.round(Math.hypot(dx, dy) * 10) / 10 };
  });
}

/** Outline templates in mm: a rectangle, or an L with a corner cut out (top-right). */
export function rectSides(w: number, d: number): Side[] {
  return [{ o: 'V', v: 0 }, { o: 'H', v: d }, { o: 'V', v: w }, { o: 'H', v: 0 }];
}
export function lSides(w: number, d: number, cutW: number, cutD: number): Side[] {
  return [{ o: 'V', v: 0 }, { o: 'H', v: d }, { o: 'V', v: w }, { o: 'H', v: cutD }, { o: 'V', v: w - cutW }, { o: 'H', v: 0 }];
}
