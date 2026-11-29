/*
 * The formula language used by item definitions. Deliberately tiny: numbers, names,
 * + - * / ( ), unary minus, and a fixed set of functions. No loops, no property
 * access beyond dotted names, no calls to anything outside FUNCS, so a definition
 * from a community pack cannot run code.
 */

export type Node =
  | { t: 'num'; v: number }
  | { t: 'name'; v: string }
  | { t: 'neg'; a: Node }
  | { t: 'bin'; op: '+' | '-' | '*' | '/'; a: Node; b: Node }
  | { t: 'call'; f: string; args: Node[] };

export class ExprError extends Error {
  constructor(msg: string, readonly src: string) { super(`${msg} in "${src}"`); }
}

const FUNCS: Record<string, { n: [number, number]; fn: (...a: number[]) => number }> = {
  min: { n: [1, 16], fn: Math.min },
  max: { n: [1, 16], fn: Math.max },
  abs: { n: [1, 1], fn: Math.abs },
  round: { n: [1, 1], fn: Math.round },
  floor: { n: [1, 1], fn: Math.floor },
  ceil: { n: [1, 1], fn: Math.ceil },
  sqrt: { n: [1, 1], fn: Math.sqrt },
  clamp: { n: [3, 3], fn: (x, lo, hi) => Math.min(Math.max(x, lo), hi) },
};
export const FUNCTION_NAMES = Object.keys(FUNCS);

const MAX_LEN = 500, MAX_DEPTH = 32;
const TOKEN = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)|(.))/y;

type Tok = { k: 'num'; v: number } | { k: 'name'; v: string } | { k: 'op'; v: string };

function lex(src: string): Tok[] {
  if (src.length > MAX_LEN) throw new ExprError('formula too long', src.slice(0, 40) + '…');
  const out: Tok[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    const m = TOKEN.exec(src);
    if (!m) break;
    if (m[1] !== undefined) out.push({ k: 'num', v: Number(m[1]) });
    else if (m[2] !== undefined) out.push({ k: 'name', v: m[2] });
    else if (m[3] !== undefined) {
      if (!'+-*/(),'.includes(m[3])) throw new ExprError(`unexpected "${m[3]}"`, src);
      out.push({ k: 'op', v: m[3] });
    }
  }
  return out;
}

export function parse(src: string): Node {
  const toks = lex(src);
  let i = 0;
  const peek = () => toks[i];
  const isOp = (v: string) => { const t = peek(); return t?.k === 'op' && t.v === v; };
  const expect = (v: string) => { if (!isOp(v)) throw new ExprError(`expected "${v}"`, src); i++; };

  const expr = (d: number): Node => {
    if (d > MAX_DEPTH) throw new ExprError('formula nested too deeply', src);
    let a = term(d);
    while (isOp('+') || isOp('-')) { const op = (toks[i++] as { v: '+' | '-' }).v; a = { t: 'bin', op, a, b: term(d) }; }
    return a;
  };
  const term = (d: number): Node => {
    let a = unary(d);
    while (isOp('*') || isOp('/')) { const op = (toks[i++] as { v: '*' | '/' }).v; a = { t: 'bin', op, a, b: unary(d) }; }
    return a;
  };
  const unary = (d: number): Node => {
    if (isOp('-')) { i++; return { t: 'neg', a: unary(d + 1) }; }
    if (isOp('+')) { i++; return unary(d + 1); }
    return atom(d);
  };
  const atom = (d: number): Node => {
    const t = peek();
    if (!t) throw new ExprError('unexpected end', src);
    if (t.k === 'num') { i++; return { t: 'num', v: t.v }; }
    if (t.k === 'name') {
      i++;
      if (isOp('(')) {
        const f = FUNCS[t.v];
        if (!f) throw new ExprError(`unknown function "${t.v}"`, src);
        i++;
        const args: Node[] = [];
        if (!isOp(')')) { args.push(expr(d + 1)); while (isOp(',')) { i++; args.push(expr(d + 1)); } }
        expect(')');
        if (args.length < f.n[0] || args.length > f.n[1]) throw new ExprError(`${t.v} takes ${f.n[0]}–${f.n[1]} arguments`, src);
        return { t: 'call', f: t.v, args };
      }
      return { t: 'name', v: t.v };
    }
    if (t.v === '(') { i++; const e = expr(d + 1); expect(')'); return e; }
    throw new ExprError(`unexpected "${t.v}"`, src);
  };

  const n = expr(0);
  if (i < toks.length) throw new ExprError(`unexpected "${(toks[i] as Tok).v}"`, src);
  return n;
}

export type Scope = Readonly<Record<string, number>>;

export function evaluate(n: Node, scope: Scope, src = ''): number {
  switch (n.t) {
    case 'num': return n.v;
    case 'name': {
      const v = Object.prototype.hasOwnProperty.call(scope, n.v) ? scope[n.v] : undefined;
      if (v === undefined) throw new ExprError(`unknown name "${n.v}"`, src);
      return v;
    }
    case 'neg': return -evaluate(n.a, scope, src);
    case 'bin': {
      const a = evaluate(n.a, scope, src), b = evaluate(n.b, scope, src);
      return n.op === '+' ? a + b : n.op === '-' ? a - b : n.op === '*' ? a * b : a / b;
    }
    case 'call': return FUNCS[n.f]!.fn(...n.args.map((x) => evaluate(x, scope, src)));
  }
}

/** Names a formula reads. */
export function names(n: Node, out = new Set<string>()): Set<string> {
  if (n.t === 'name') out.add(n.v);
  else if (n.t === 'neg') names(n.a, out);
  else if (n.t === 'bin') { names(n.a, out); names(n.b, out); }
  else if (n.t === 'call') n.args.forEach((a) => names(a, out));
  return out;
}

const cache = new Map<string, Node>();
/** Evaluate a number or a formula string. */
export function calc(e: number | string, scope: Scope): number {
  if (typeof e === 'number') return e;
  let n = cache.get(e);
  if (!n) { n = parse(e); if (cache.size < 5000) cache.set(e, n); }
  return evaluate(n, scope, e);
}
