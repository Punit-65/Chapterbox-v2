// 🔢 numpy's arithmetic to the last digit, for the 🤖 models ported from chapterbox/ml.py: its sums (numpy adds in pairs,
// in its own order), weighted averages, medians and percentiles. And its random numbers, so the 📈 finish forecast
// draws the same possible futures as the Streamlit app: np.random.default_rng(seed) (SeedSequence, then PCG64) with
// .random(n) and .choice(a, n), and the old RandomState(seed) (Mersenne Twister) shuffle that scikit-learn's KFold uses.
// Checked against numpy itself in tests/ml.test.ts.

// ---------------- sums, averages, medians, percentiles ----------------
function pairwise(a: ArrayLike<number>, lo: number, n: number): number {
  if (n < 8) {
    let res = -0;
    for (let i = 0; i < n; i++) res += a[lo + i];
    return res;
  }
  if (n <= 128) {
    let r0 = a[lo], r1 = a[lo + 1], r2 = a[lo + 2], r3 = a[lo + 3], r4 = a[lo + 4], r5 = a[lo + 5], r6 = a[lo + 6], r7 = a[lo + 7];
    let i = 8;
    for (; i < n - (n % 8); i += 8) {
      const j = lo + i;
      r0 += a[j]; r1 += a[j + 1]; r2 += a[j + 2]; r3 += a[j + 3]; r4 += a[j + 4]; r5 += a[j + 5]; r6 += a[j + 6]; r7 += a[j + 7];
    }
    let res = (r0 + r1 + (r2 + r3)) + (r4 + r5 + (r6 + r7));
    for (; i < n; i++) res += a[lo + i];
    return res;
  }
  let n2 = Math.floor(n / 2);
  n2 -= n2 % 8;
  return pairwise(a, lo, n2) + pairwise(a, lo + n2, n - n2);
}

/** np.sum of a 1-D float array. */
export const npSum = (a: ArrayLike<number>): number => 0 + pairwise(a, 0, a.length);
/** np.mean. */
export const npMean = (a: ArrayLike<number>): number => npSum(a) / a.length;
/** np.average(a, weights=w). */
export function npAverage(a: ArrayLike<number>, w: ArrayLike<number>): number {
  const prod = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) prod[i] = a[i] * w[i];
  return npSum(prod) / npSum(w);
}
/** np.median. */
export function npMedian(a: ArrayLike<number>): number {
  const b = Float64Array.from(a).sort();
  const n = b.length, h = n >> 1;
  return n % 2 ? b[h] : (b[h - 1] + b[h]) / 2;
}
/** np.percentile(a, p) (its default, linear interpolation between the two nearest values). */
export function npPercentile(a: ArrayLike<number>, p: number): number {
  const b = Float64Array.from(a).sort();
  const n = b.length;
  const vi = (n - 1) * (p / 100);
  const lo = Math.floor(vi), g = vi - lo;
  const x = b[lo], y = b[Math.min(lo + 1, n - 1)];
  const d = y - x;
  return g >= 0.5 ? y - d * (1 - g) : x + d * g;
}
/** np.clip for one number. */
export const clip = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);

// ---------------- np.random.default_rng(seed) ----------------
const M32 = 0x100000000;
const u32 = (x: number) => x >>> 0;

/** SeedSequence(entropy).generate_state(n, uint64), as [high, low] 32-bit halves. */
function seedState(entropy: number, words64: number): [number, number][] {
  const words: number[] = [];
  let e = Math.trunc(entropy);
  do {
    words.push(e % M32);
    e = Math.floor(e / M32);
  } while (e > 0);
  let hc = 0x43b0d7e5;
  const hashmix = (v: number) => {
    v = u32(v ^ hc);
    hc = u32(Math.imul(hc, 0x931e8875));
    v = u32(Math.imul(v, hc));
    return u32(v ^ (v >>> 16));
  };
  const mix = (x: number, y: number) => {
    const r = u32(Math.imul(0xca01f9dd, x) - Math.imul(0x4973f715, y));
    return u32(r ^ (r >>> 16));
  };
  const pool = [0, 1, 2, 3].map((i) => hashmix(i < words.length ? words[i] : 0));
  for (let s = 0; s < 4; s++) for (let d = 0; d < 4; d++) if (s !== d) pool[d] = mix(pool[d], hashmix(pool[s]));
  for (let s = 4; s < words.length; s++) for (let d = 0; d < 4; d++) pool[d] = mix(pool[d], hashmix(words[s]));
  let hb = 0x8b51f9dd;
  const out32: number[] = [];
  for (let i = 0; i < words64 * 2; i++) {
    let v = u32(pool[i % 4] ^ hb);
    hb = u32(Math.imul(hb, 0x58f38ded));
    v = u32(Math.imul(v, hb));
    out32.push(u32(v ^ (v >>> 16)));
  }
  return Array.from({ length: words64 }, (_, k) => [out32[2 * k + 1], out32[2 * k]]);
}

// 128-bit numbers as 8 limbs of 16 bits, lowest first
const MULT = [0xf645, 0x9fcc, 0xdf64, 0x4385, 0x5da4, 0x1fc6, 0xed05, 0x2360]; // PCG's default 128-bit multiplier
const limbs = (hi: [number, number], lo: [number, number]) =>
  [lo[1] & 0xffff, lo[1] >>> 16, lo[0] & 0xffff, lo[0] >>> 16, hi[1] & 0xffff, hi[1] >>> 16, hi[0] & 0xffff, hi[0] >>> 16];

/** numpy's Generator over PCG64, for what the forecast uses: random() and choice() with replacement. */
export class Generator {
  private st: number[] = [0, 0, 0, 0, 0, 0, 0, 0];
  private inc: number[];
  private has32 = false;
  private u32 = 0;

  constructor(seed: number) {
    const [s0, s1, i0, i1] = seedState(seed, 4);
    const initstate = limbs(s0, s1), initseq = limbs(i0, i1);
    // inc = (initseq << 1) | 1
    this.inc = initseq.map((x, k) => ((x << 1) & 0xffff) | (k ? initseq[k - 1] >>> 15 : 1));
    this.step();
    let carry = 0;
    for (let k = 0; k < 8; k++) {
      const v = this.st[k] + initstate[k] + carry;
      this.st[k] = v & 0xffff;
      carry = v >>> 16;
    }
    this.step();
  }

  private step() {
    const s = this.st, out = new Array<number>(8);
    let carry = 0;
    for (let k = 0; k < 8; k++) {
      let acc = carry + this.inc[k];
      for (let i = 0; i <= k; i++) acc += s[i] * MULT[k - i];
      const lo = acc % 65536;
      out[k] = lo;
      carry = (acc - lo) / 65536;
    }
    this.st = out;
  }

  /** The next 64 random bits, as [high 32, low 32]. */
  next64(): [number, number] {
    this.step();
    const s = this.st;
    const xh = u32(((s[7] << 16) | s[6]) ^ ((s[3] << 16) | s[2]));
    const xl = u32(((s[5] << 16) | s[4]) ^ ((s[1] << 16) | s[0]));
    const rot = s[7] >>> 10;
    if (rot === 0) return [xh, xl];
    if (rot === 32) return [xl, xh];
    if (rot < 32) return [u32((xh >>> rot) | (xl << (32 - rot))), u32((xl >>> rot) | (xh << (32 - rot)))];
    const r = rot - 32;
    return [u32((xl >>> r) | (xh << (32 - r))), u32((xh >>> r) | (xl << (32 - r)))];
  }

  private next32(): number {
    if (this.has32) {
      this.has32 = false;
      return this.u32;
    }
    const [hi, lo] = this.next64();
    this.has32 = true;
    this.u32 = hi;
    return lo;
  }

  /** rng.random(): a number in [0, 1). */
  random(): number {
    const [hi, lo] = this.next64();
    return (hi * 2097152 + (lo >>> 11)) / 9007199254740992;
  }

  /** rng.random(n). */
  randoms(n: number): Float64Array {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = this.random();
    return out;
  }

  /** A whole number from 0 to rng (Lemire's method, the way numpy's integers() does it for small ranges). */
  private bounded(rng: number): number {
    if (rng === 0) return 0;
    const excl = rng + 1;
    let [hi, lo] = mul32(this.next32(), excl);
    if (lo < excl) {
      const thr = (0xffffffff - rng) % excl;
      while (lo < thr) [hi, lo] = mul32(this.next32(), excl);
    }
    return hi;
  }

  /** rng.choice(a, n): n picks from a, with replacement. */
  choice(a: ArrayLike<number>, n: number): Float64Array {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = a[this.bounded(a.length - 1)];
    return out;
  }
}

/** a × b for two 32-bit numbers, exactly: [high 32 bits, low 32 bits]. */
function mul32(a: number, b: number): [number, number] {
  const a0 = a & 0xffff, a1 = a >>> 16, b0 = b & 0xffff, b1 = b >>> 16;
  const p00 = a0 * b0;
  const mid = a0 * b1 + a1 * b0 + Math.floor(p00 / 65536);
  const lo = u32((mid % 65536) * 65536 + (p00 % 65536));
  return [a1 * b1 + Math.floor(mid / 65536), lo];
}

// ---------------- RandomState(seed).shuffle: the Mersenne Twister ----------------
export class MT19937 {
  private key = new Array<number>(624);
  private pos = 624;

  constructor(seed: number) {
    let s = u32(seed);
    for (let i = 0; i < 624; i++) {
      this.key[i] = s;
      s = u32(Math.imul(1812433253, s ^ (s >>> 30)) + i + 1);
    }
  }

  private gen() {
    const k = this.key;
    for (let i = 0; i < 624; i++) {
      const y = (k[i] & 0x80000000) | (k[(i + 1) % 624] & 0x7fffffff);
      k[i] = u32(k[(i + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0));
    }
    this.pos = 0;
  }

  next32(): number {
    if (this.pos === 624) this.gen();
    let y = this.key[this.pos++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return u32(y);
  }

  /** A whole number from 0 to max (numpy's random_interval). */
  interval(max: number): number {
    if (max === 0) return 0;
    let mask = max;
    for (const sh of [1, 2, 4, 8, 16]) mask |= mask >>> sh;
    for (;;) {
      const v = u32(this.next32() & mask);
      if (v <= max) return v;
    }
  }

  /** RandomState.shuffle of a list, in place. */
  shuffle<T>(a: T[]): T[] {
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.interval(i);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}

/** scikit-learn's KFold(n_splits, shuffle=True, random_state=seed).split(range(n)): [train, test] index lists. */
export function kfold(n: number, splits: number, seed = 0): [number[], number[]][] {
  const idx = new MT19937(seed).shuffle(Array.from({ length: n }, (_, i) => i));
  const out: [number[], number[]][] = [];
  let cur = 0;
  for (let f = 0; f < splits; f++) {
    const size = Math.floor(n / splits) + (f < n % splits ? 1 : 0);
    const test = new Set(idx.slice(cur, cur + size));
    cur += size;
    const all = Array.from({ length: n }, (_, i) => i);
    out.push([all.filter((i) => !test.has(i)), all.filter((i) => test.has(i))]);
  }
  return out;
}
