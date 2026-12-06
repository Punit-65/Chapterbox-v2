// Small helpers that do arithmetic the way Python does, so the ported planner makes exactly the same plan as the
// Streamlit app (same minutes, same ties, same order).

/** Python's round(): exact halves go to the even number (22.5 → 22), everything else to the nearest whole number. */
export function roundHalfEven(x: number): number {
  if (!Number.isFinite(x)) return x;
  const f = Math.floor(x), d = x - f; // exact: x and floor(x) are close enough that the difference has no rounding
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** Python's sum() of floats (3.12 and later): Neumaier's compensated sum, so long sums come out the same to the last bit. */
export function pySum(xs: Iterable<number>): number {
  let f = 0, c = 0, first = true;
  for (const x of xs) {
    if (first) {
      f = x;
      first = false;
      continue;
    }
    const t = f + x;
    if (Math.abs(f) >= Math.abs(x)) c += f - t + x;
    else c += x - t + f;
    f = t;
  }
  return c && Number.isFinite(c) ? f + c : f;
}

/** Python's a % n for a positive n (never negative). */
export const pyMod = (a: number, n: number) => ((a % n) + n) % n;

/** Python's float(x): a number, true/false, or text that reads as a number; null where Python raises an error. */
export function pyFloat(v: unknown): number | null {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return Number(t);
  if (/^[+-]?(inf|infinity)$/i.test(t)) return t.startsWith('-') ? -Infinity : Infinity;
  if (/^[+-]?nan$/i.test(t)) return NaN;
  return null;
}

/** Python's int(x) for what the app stores (numbers, true/false, whole numbers written as text); null if Python would fail. */
export function pyInt(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v)) return parseInt(v, 10);
  return null;
}

/** A short, steady fingerprint of some text (the same text always gives the same 12 hex characters). */
export function shortHash(text: string, n = 12): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (x: number) => (x >>> 0).toString(16).padStart(8, '0');
  return (hex(h2) + hex(h1)).slice(0, n);
}

/** JSON with object keys in sorted order, so the same data always gives the same text. */
export function stableJson(x: unknown): string {
  if (x === undefined) return 'null';
  if (x === null || typeof x !== 'object') return JSON.stringify(x) ?? 'null';
  if (Array.isArray(x)) return '[' + x.map(stableJson).join(',') + ']';
  const o = x as Record<string, unknown>;
  return '{' + Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stableJson(o[k])).join(',') + '}';
}

/** Python's bool(x): None, False, 0, empty text, an empty list and an empty dict are false; everything else is true. */
export function pyBool(x: unknown): boolean {
  if (Array.isArray(x)) return x.length > 0;
  if (x && typeof x === 'object') return Object.keys(x).length > 0;
  return !!x;
}
