/** All lengths in the model are whole millimetres. */
export type Mm = number;
export type Unit = 'mm' | 'cm' | 'm' | 'in' | 'ftin';
export const UNITS: readonly Unit[] = ['mm', 'cm', 'm', 'in', 'ftin'];

const MM_PER: Record<Exclude<Unit, 'ftin'>, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 };

/** Round to whole mm; -0 becomes 0. */
export const toMm = (x: number): Mm => {
  const r = Math.round(x);
  return r === 0 ? 0 : r;
};

const FT_IN = /^(?:(\d+(?:\.\d+)?)\s*(?:'|′|ft|feet|foot))?\s*(?:(\d+(?:\.\d+)?)\s*(?:"|″|in|inch|inches)?)?$/i;
const SUFFIX = /^(-?\d+(?:\.\d+)?)\s*(mm|cm|m|in|inch|inches|"|″)?$/i;

/**
 * Parse what a person typed into whole mm. `unit` is the field's unit; an explicit
 * suffix ("120 cm", "4'2\"") wins over it. Returns null for blank or unreadable input.
 */
export function parseLength(text: string, unit: Unit): Mm | null {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  const s = SUFFIX.exec(t);
  if (s) {
    const v = Number(s[1]);
    const suf = s[2]?.toLowerCase();
    if (suf) {
      const u: Exclude<Unit, 'ftin'> = suf === 'mm' ? 'mm' : suf === 'cm' ? 'cm' : suf === 'm' ? 'm' : 'in';
      return toMm(v * MM_PER[u]);
    }
    if (unit === 'ftin') return toMm(v * 25.4); // bare number in a ft·in field = inches
    return toMm(v * MM_PER[unit]);
  }
  const f = FT_IN.exec(t);
  if (f && (f[1] || f[2])) return toMm(((Number(f[1] ?? 0) * 12) + Number(f[2] ?? 0)) * 25.4);
  return null;
}

const trim = (x: number, dp: number) => {
  const s = x.toFixed(dp);
  return dp ? s.replace(/\.?0+$/, '') : s;
};

/** Format mm for display. ft·in rounds to the nearest quarter inch. */
export function formatLength(mm: Mm, unit: Unit, opts: { suffix?: boolean } = {}): string {
  const sign = mm < 0 ? '−' : '';
  const a = Math.abs(mm);
  let body: string;
  switch (unit) {
    case 'mm': body = String(Math.round(a)); break;
    case 'cm': body = trim(a / 10, 1); break;
    case 'm': body = (a / 1000).toFixed(3); break;
    case 'in': body = trim(a / 25.4, 2); break;
    case 'ftin': {
      const q = Math.round((a / 25.4) * 4);
      const ft = Math.floor(q / 48), r = q - ft * 48, inch = Math.floor(r / 4), frac = ['', '¼', '½', '¾'][r % 4];
      return sign + (ft ? `${ft}′ ` : '') + `${inch}${frac}″`;
    }
  }
  return sign + body + (opts.suffix ? ` ${unit}` : '');
}
