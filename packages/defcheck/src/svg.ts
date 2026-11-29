import type { Case } from './check.js';
import type { Shape } from '@debkosh/naksha-core';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function draw(s: Shape, cls: string): string {
  if ('circle' in s) return `<circle class="${cls}" cx="${s.circle.cx ?? 0}" cy="${s.circle.cy ?? 0}" r="${s.circle.r}"/>`;
  if ('rect' in s) { const { w, d, cx = 0, cy = 0 } = s.rect; return `<rect class="${cls}" x="${cx - w / 2}" y="${cy - d / 2}" width="${w}" height="${d}"/>`; }
  return s.points.map((q) => `<circle class="${cls} pt" cx="${q.x}" cy="${q.y}" r="15"/>`).join('');
}

function extent(s: Shape): number {
  if ('circle' in s) return s.circle.r + Math.hypot(s.circle.cx ?? 0, s.circle.cy ?? 0);
  if ('rect' in s) return Math.hypot(s.rect.w, s.rect.d) / 2 + Math.hypot(s.rect.cx ?? 0, s.rect.cy ?? 0);
  return Math.max(0, ...s.points.map((q) => Math.hypot(q.x, q.y))) + 15;
}

export function caseSvg(c: Case): string {
  const s = c.snap!;
  const shapes = [s.footprint, ...Object.values(s.zones)];
  const R = Math.max(100, ...shapes.map(extent)) * 1.1;
  const body = Object.entries(s.zones).map(([k, z]) => draw(z, `zone z-${k}`)).join('') + draw(s.footprint, 'fp');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-R} ${-R} ${2 * R} ${2 * R}" width="220" height="220"><style>.fp{fill:#e9e1d3;stroke:#3b342b;stroke-width:${R / 80}}.zone{fill:none;stroke:#1b5fd0;stroke-width:${R / 120};stroke-dasharray:${R / 30} ${R / 50}}.pt{fill:#c8371f;stroke:none}</style><line x1="${-R}" y1="0" x2="${R}" y2="0" stroke="#ccc" stroke-width="${R / 200}"/><line x1="0" y1="${-R}" x2="0" y2="${R}" stroke="#ccc" stroke-width="${R / 200}"/>${body}</svg>`;
}

export function indexHtml(cases: Case[], errors: string[], warnings: string[]): string {
  const groups = new Map<string, Case[]>();
  for (const c of cases) groups.set(c.def, [...(groups.get(c.def) ?? []), c]);
  const sec = [...groups].map(([id, cs]) => `<h2>${esc(id)}</h2><div class="g">${cs.map((c) => `<figure>${caseSvg(c)}<figcaption>${esc(c.label)}<br><small>h ${c.snap!.heightMm} · elev ${c.snap!.elevMm}</small></figcaption></figure>`).join('')}</div>`).join('');
  const list = (t: string, xs: string[]) => xs.length ? `<h3>${t} (${xs.length})</h3><ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  return `<!doctype html><meta charset="utf-8"><title>naksha defcheck</title><style>body{font:14px system-ui;margin:16px}.g{display:flex;flex-wrap:wrap;gap:8px}figure{margin:0;border:1px solid #ddd;border-radius:8px;padding:6px}figcaption{font-size:12px;max-width:220px}</style><h1>Definition check</h1>${list('Errors', errors)}${list('Notes at range limits', warnings)}${sec}`;
}
