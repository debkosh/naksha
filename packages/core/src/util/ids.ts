export type Id = string;
export type IdFactory = () => Id;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** RFC 9562 UUIDv7: 48-bit ms timestamp, then random bits. Sortable by creation time. */
export function uuidv7(now = Date.now()): Id {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  let t = now;
  for (let i = 5; i >= 0; i--) { b[i] = t & 0xff; t = Math.floor(t / 256); }
  b[6] = (b[6]! & 0x0f) | 0x70;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = hex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Deterministic ids for tests and fixtures: prefix-1, prefix-2, … */
export function counterIds(prefix = 'id'): IdFactory {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

/*
 * Order keys: strings that sort with plain `<` and always leave room between two keys.
 * Same contract as synckosh's Between, so records can move to it without rewriting keys.
 */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const MID = DIGITS.length >> 1;

/** A key strictly between a and b (either may be undefined for open ends). */
export function keyBetween(a?: string, b?: string): string {
  if (a !== undefined && b !== undefined && !(a < b)) throw new Error(`keyBetween: ${a} !< ${b}`);
  let out = '';
  for (let i = 0; ; i++) {
    const da = a !== undefined && i < a.length ? DIGITS.indexOf(a[i]!) : 0;
    const db = b !== undefined && i < b.length ? DIGITS.indexOf(b[i]!) : DIGITS.length;
    if (db - da > 1) {
      const m = a === undefined && b === undefined && i === 0 ? MID : Math.floor((da + db) / 2);
      return out + DIGITS[m];
    }
    out += DIGITS[da];
    // once we are strictly above a's prefix, b no longer constrains
    if (b !== undefined && da < db) b = undefined;
  }
}

/** n increasing keys, evenly spread. */
export function keysFor(n: number): string[] {
  const out: string[] = [];
  let prev: string | undefined;
  for (let i = 0; i < n; i++) { prev = keyBetween(prev, undefined); out.push(prev); }
  return out;
}
