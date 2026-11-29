import { defaults, names, parse, Registry, snapshot, validate, FUNCTION_NAMES, type ItemDef, type ParamValue, type PlanSnapshot, type ResolvedDef, type Shape } from '@debkosh/naksha-core';

export interface Case { def: string; label: string; params: Record<string, ParamValue>; snap?: PlanSnapshot; }
export interface Report { errors: string[]; warnings: string[]; cases: Case[]; }

const CTX = { ceilingMm: 3050 };
const PLACEABLE_FIELDS = ['mount', 'plan', 'body'] as const;

/** Structural checks on the raw JSON, before resolving `extends`. */
function lint(d: ItemDef, all: Set<string>, err: (m: string) => void) {
  if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9-]*)+$/.test(d.id ?? '')) err(`${d.id}: id must look like "kind.variant"`);
  if (!Number.isInteger(d.version) || d.version < 1) err(`${d.id}: version must be a whole number ≥ 1`);
  if (d.extends && !all.has(d.extends)) err(`${d.id}: extends unknown "${d.extends}"`);
  const exprs: [string, unknown][] = [];
  const walk = (where: string, x: unknown) => {
    if (typeof x === 'string') exprs.push([where, x]);
    else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) walk(`${where}.${k}`, v);
  };
  walk('derived', d.derived); walk('plan.footprint', d.plan?.footprint); walk('zones', d.zones); walk('body', d.body);
  (d.constraints ?? []).forEach((c, i) => walk(`constraints[${i}]`, c.expr));
  for (const [where, e] of exprs) {
    try { const n = parse(e as string); for (const nm of names(n)) if (FUNCTION_NAMES.includes(nm)) err(`${d.id} ${where}: "${nm}" is a function name`); }
    catch (x) { err(`${d.id} ${where}: ${(x as Error).message}`); }
  }
  for (const [k, p] of Object.entries(d.params ?? {})) {
    if (p.type === 'enum' && !(p.options?.length)) err(`${d.id} params.${k}: enum needs options`);
    if (p.min !== undefined && p.max !== undefined && p.min > p.max) err(`${d.id} params.${k}: min > max`);
  }
}

function sizes(s: Shape): number[] {
  if ('circle' in s) return [s.circle.r];
  if ('rect' in s) return [s.rect.w, s.rect.d];
  return [];
}

export function checkAll(raw: ItemDef[]): Report {
  const errors: string[] = [], warnings: string[] = [], cases: Case[] = [];
  const ids = new Set(raw.map((d) => d.id));
  if (ids.size !== raw.length) errors.push('duplicate definition ids');
  raw.forEach((d) => lint(d, ids, (m) => errors.push(m)));
  const R = new Registry(raw);
  for (const id of R.ids()) {
    let d: ResolvedDef;
    try { d = R.get(id); } catch (e) { errors.push((e as Error).message); continue; }
    if (d.abstract) continue;
    for (const f of PLACEABLE_FIELDS) if (!d[f]) errors.push(`${id}: missing "${f}"`);
    const base = defaults(d);
    const run = (label: string, params: Record<string, ParamValue>, strict: boolean) => {
      const probs = validate(d, params, CTX);
      // At a single range limit a constraint may legitimately fail (a long downrod in a
      // low room): note it. Defaults, presets and options must be fully valid.
      for (const p of probs) (strict ? errors : warnings).push(`${id} ${label}: ${p.where}: ${p.message}`);
      try {
        const snap = snapshot(d, params, CTX, `${d.name} · ${label}`);
        for (const sh of [snap.footprint, ...Object.values(snap.zones)]) {
          const ok = sizes(sh).every((v) => Number.isFinite(v) && v > 0) && ('points' in sh ? sh.points.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y)) : true);
          if (!ok) errors.push(`${id} ${label}: a shape has a zero, negative or non-finite size`);
        }
        if (!Number.isFinite(snap.heightMm) || !Number.isFinite(snap.elevMm)) errors.push(`${id} ${label}: body height or elevation is not finite`);
        cases.push({ def: id, label, params, snap });
      } catch (e) { errors.push(`${id} ${label}: ${(e as Error).message}`); }
    };
    run('defaults', base, true);
    for (const [k, pr] of Object.entries(d.presets)) {
      const unknown = Object.keys(pr.params).filter((p) => !(p in d.params));
      if (unknown.length) errors.push(`${id} preset ${k}: unknown params ${unknown.join(', ')}`);
      run(`preset ${k}`, { ...base, ...pr.params }, true);
    }
    for (const [k, p] of Object.entries(d.params)) {
      if (p.type === 'enum') { for (const o of p.options ?? []) if (o !== p.default) run(`${k}=${o}`, { ...base, [k]: o }, true); continue; }
      if (p.min !== undefined) run(`${k} min`, { ...base, [k]: p.min }, false);
      if (p.max !== undefined) run(`${k} max`, { ...base, [k]: p.max }, false);
    }
  }
  return { errors, warnings, cases };
}
