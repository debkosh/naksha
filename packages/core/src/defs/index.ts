import { calc, names, parse, ExprError, type Scope } from '../expr/index.js';
import type { ParamValue, PlanSnapshot, Shape } from '../schema/types.js';

/*
 * Item definitions are data. A definition lists its parameters, formulas over them,
 * how it mounts, how it draws in 2D, the zones the rules read, and how it builds in
 * 3D. Variants are presets; a new shape `extends` a base and adds its own params.
 */

/** A number, or a formula over params, derived values and `room.*`. */
export type Expr = number | string;

export interface ParamDef {
  type: 'length' | 'number' | 'int' | 'angle' | 'enum' | 'bool' | 'color';
  default: ParamValue;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  label?: string;
}

export type ShapeDef =
  | { circle: { r: Expr; cx?: Expr; cy?: Expr } }
  | { rect: { w: Expr; d: Expr; cx?: Expr; cy?: Expr } }
  | { points: { x: Expr; y: Expr }[] };

export interface ItemDef {
  id: string;
  version: number;
  name: string;
  extends?: string;
  /** Bases that are never placed themselves. */
  abstract?: boolean;
  category: 'fixture' | 'furniture';
  tags?: string[];
  params?: Record<string, ParamDef>;
  derived?: Record<string, Expr>;
  /** Each must evaluate to ≥ 0 for a valid item. */
  constraints?: { expr: Expr; message: string }[];
  /**
   * How it mounts. Local frame: x across the item, y from back (−) to front (+); the front
   * faces the room. `against: 'wall'` turns a floor item's back to a wall it's dropped near.
   */
  mount?: { surface: 'ceiling' | 'wall' | 'floor' | 'recessed'; anchor: 'centre' | 'edge'; rotations: number[]; against?: 'wall' };
  plan?: { footprint: ShapeDef; symbol?: string };
  zones?: Record<string, ShapeDef>;
  /** Body height and bottom above the floor, used by the 3D fallback box. */
  body?: { height: Expr; elev: Expr };
  model?: { generator?: string; library?: { hash: string } };
  animations?: { part: string; kind: 'spin' | 'glow'; when: string; rate?: Expr }[];
  states?: Record<string, ParamDef>;
  presets?: Record<string, { label?: string; params: Record<string, ParamValue> }>;
}

/** A definition with its `extends` chain merged in. */
export type ResolvedDef = Omit<ItemDef, 'extends'> & {
  chain: string[];
  params: Record<string, ParamDef>;
  derived: Record<string, Expr>;
  zones: Record<string, ShapeDef>;
  tags: string[];
  constraints: { expr: Expr; message: string }[];
  presets: Record<string, { label?: string; params: Record<string, ParamValue> }>;
};

export class DefError extends Error {}

export class Registry {
  private raw = new Map<string, ItemDef>();
  private resolved = new Map<string, ResolvedDef>();

  constructor(defs: ItemDef[] = []) { defs.forEach((d) => this.add(d)); }

  add(d: ItemDef) { this.raw.set(d.id, d); this.resolved.clear(); return this; }
  ids() { return [...this.raw.keys()]; }
  has(id: string) { return this.raw.has(id); }

  /** "fan.ceiling" or "fan.ceiling@1". */
  get(ref: string): ResolvedDef {
    const id = ref.split('@')[0]!;
    const hit = this.resolved.get(id);
    if (hit) return hit;
    const r = this.resolve(id, []);
    this.resolved.set(id, r);
    return r;
  }

  private resolve(id: string, seen: string[]): ResolvedDef {
    const d = this.raw.get(id);
    if (!d) throw new DefError(`unknown definition "${id}"`);
    if (seen.includes(id)) throw new DefError(`extends cycle: ${[...seen, id].join(' → ')}`);
    const base = d.extends ? this.resolve(d.extends, [...seen, id]) : undefined;
    const { extends: _x, ...own } = d;
    return {
      ...base,
      ...own,
      abstract: d.abstract ?? false,
      chain: [...(base?.chain ?? []), id],
      params: { ...base?.params, ...d.params },
      derived: { ...base?.derived, ...d.derived },
      zones: { ...base?.zones, ...d.zones },
      tags: [...new Set([...(base?.tags ?? []), ...(d.tags ?? [])])],
      constraints: [...(base?.constraints ?? []), ...(d.constraints ?? [])],
      presets: { ...d.presets }, // presets are not inherited: a base's sizes rarely fit a child
    };
  }
}

export interface Context { ceilingMm: number; }

export function defaults(d: ResolvedDef): Record<string, ParamValue> {
  return Object.fromEntries(Object.entries(d.params).map(([k, p]) => [k, p.default]));
}

/**
 * The numeric scope a definition's formulas see: params, `room.ceiling`, then derived
 * values in dependency order. Enum params are not numbers and are left out.
 */
export function scopeFor(d: ResolvedDef, params: Record<string, ParamValue>, ctx: Context): Record<string, number> {
  const s: Record<string, number> = { 'room.ceiling': ctx.ceilingMm };
  for (const [k, p] of Object.entries(d.params)) {
    const v = params[k] ?? p.default;
    if (typeof v === 'number') s[k] = v;
    else if (typeof v === 'boolean') s[k] = v ? 1 : 0;
  }
  const pending = new Map(Object.entries(d.derived));
  while (pending.size) {
    let progressed = false;
    for (const [k, e] of pending) {
      const need = typeof e === 'number' ? [] : [...names(parse(e))];
      if (need.every((n) => n in s)) { s[k] = calc(e, s); pending.delete(k); progressed = true; }
    }
    if (!progressed) {
      const [k, e] = pending.entries().next().value!;
      const missing = typeof e === 'number' ? [] : [...names(parse(e))].filter((n) => !(n in s) && !pending.has(n));
      throw new DefError(missing.length ? `${d.id}: derived "${k}" reads unknown ${missing.join(', ')}` : `${d.id}: derived values form a cycle (${[...pending.keys()].join(', ')})`);
    }
  }
  return s;
}

function shape(sd: ShapeDef, s: Scope): Shape {
  const n = (e: Expr | undefined) => (e === undefined ? undefined : Math.round(calc(e, s)));
  if ('circle' in sd) return { circle: clean({ r: n(sd.circle.r)!, cx: n(sd.circle.cx), cy: n(sd.circle.cy) }) };
  if ('rect' in sd) return { rect: clean({ w: n(sd.rect.w)!, d: n(sd.rect.d)!, cx: n(sd.rect.cx), cy: n(sd.rect.cy) }) };
  return { points: sd.points.map((p) => ({ x: n(p.x)!, y: n(p.y)! })) };
}
/** Drop centre offsets that are absent or zero. */
const clean = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== undefined && !((k === 'cx' || k === 'cy') && v === 0))) as T;

export interface Problem { where: string; message: string; }

/** Range, option and constraint checks for one set of values. */
export function validate(d: ResolvedDef, params: Record<string, ParamValue>, ctx: Context): Problem[] {
  const out: Problem[] = [];
  for (const [k, p] of Object.entries(d.params)) {
    const v = params[k] ?? p.default;
    if (p.type === 'enum') { if (!p.options?.includes(String(v))) out.push({ where: k, message: `"${v}" is not one of ${p.options?.join(', ')}` }); continue; }
    if (p.type === 'bool') { if (typeof v !== 'boolean') out.push({ where: k, message: 'must be true or false' }); continue; }
    if (p.type === 'color') { if (v !== '' && !/^#[0-9a-f]{6}$/i.test(String(v))) out.push({ where: k, message: `"${v}" is not a colour like #a8835a` }); continue; }
    if (typeof v !== 'number' || !Number.isFinite(v)) { out.push({ where: k, message: 'must be a number' }); continue; }
    if (p.type === 'int' && !Number.isInteger(v)) out.push({ where: k, message: 'must be a whole number' });
    if (p.min !== undefined && v < p.min) out.push({ where: k, message: `${v} is below ${p.min}` });
    if (p.max !== undefined && v > p.max) out.push({ where: k, message: `${v} is above ${p.max}` });
  }
  try {
    const s = scopeFor(d, params, ctx);
    for (const c of d.constraints) if (calc(c.expr, s) < 0) out.push({ where: String(c.expr), message: c.message });
  } catch (e) {
    out.push({ where: d.id, message: (e as Error).message });
  }
  return out;
}

/** The 2D-complete snapshot stored on every placed object. */
export function snapshot(d: ResolvedDef, params: Record<string, ParamValue>, ctx: Context, label = d.name): PlanSnapshot {
  if (!d.plan) throw new DefError(`${d.id} has no plan footprint`);
  const s = scopeFor(d, params, ctx);
  const body = d.body ?? { height: 0, elev: 0 };
  return {
    footprint: shape(d.plan.footprint, s),
    zones: Object.fromEntries(Object.entries(d.zones).map(([k, z]) => [k, shape(z, s)])),
    tags: d.tags,
    label,
    ...(d.plan.symbol ? { symbol: d.plan.symbol } : {}),
    heightMm: Math.round(calc(body.height, s)),
    elevMm: Math.round(calc(body.elev, s)),
  };
}

export { ExprError };
