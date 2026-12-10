// 🧩 Practice: every chapter of a coding course gets a task, the task's answer is right (worked out again here by real
// code), and a chapter is done only once its task is solved.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyStore, parts, setDone, statDay, type Store, type Video } from '@/lib/model';
import {
  allTasks, assign, checkAnswer, finishPart, langOf, langOfCourse, needsPractice, practiceFor, solve, solved, topicOf, TOPICS, topicsOf,
  watchedOnly, type Lang, type OutTask,
} from '@/lib/practice';
import { addStarter, examOf, optionById } from '@/lib/starters';

const FX: Record<string, string> = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures/code-chapters.json'), 'utf8'));

// ---------------- every answer, worked out again ----------------
const isPrime = (n: number) => {
  if (n < 2) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
};
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const fib = (n: number): number => (n < 2 ? n : fib(n - 1) + fib(n - 2));
const fact = (n: number): number => (n ? n * fact(n - 1) : 1);
const hanoi = (n: number): number => (n ? 2 * hanoi(n - 1) + 1 : 0);
const digits = (n: bigint): bigint => (n ? (n % 10n) + digits(n / 10n) : 0n);
const leap = (y: number) => (y % 400 === 0 ? 'yes' : y % 100 === 0 ? 'no' : y % 4 === 0 ? 'yes' : 'no');
const grade = (m: number) => (m >= 90 ? 'A' : m >= 75 ? 'B' : m >= 50 ? 'C' : 'F');
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const REF: Record<string, () => string | number> = {
  'b-hello': () => 'Hello, Chapterbox!',
  'b-pow': () => 2 ** 20 - 12345,
  'b-secs': () => 60 * 60 * 24 * 365,
  'v-bill': () => (499 * 7 * 0.85).toFixed(2),
  'v-temp': () => ((98.6 - 32) * 5) / 9,
  'v-swap': () => {
    let a = 12, b = 45;
    a = a + b; b = a - b; a = a - b;
    return a * 100 + b;
  },
  'o-mod': () => 987654321 % 97,
  'o-prec': () => 7 + Math.trunc((3 * (10 - 4)) / 2) - (8 % 3),
  'o-digits': () => sum('4815162342'.split('').map(Number)),
  'c-leap': () => [1900, 2000, 2024, 2100].map(leap).join(' '),
  'c-grade': () => [95, 75, 49, 50, 89].map(grade).join(''),
  'c-range': () => 102 - -5,
  'l-35': () => sum(range(1, 999).filter((i) => i % 3 === 0 || i % 5 === 0)),
  'l-primes': () => range(1, 999).filter(isPrime).length,
  'l-stars': () => sum(range(1, 25)),
  'l-collatz': () => {
    let n = 27, c = 0;
    while (n !== 1) { n = n % 2 ? 3 * n + 1 : n / 2; c++; }
    return c;
  },
  's-vowels': () => [...'Programming is not about typing, it is about thinking'.toLowerCase()].filter((c) => 'aeiou'.includes(c)).length,
  's-rev': () => 'tutorial hell ends today'.split(' ').map((w) => [...w].reverse().join('')).join(' '),
  's-pal': () => ['level', 'chapter', 'racecar', 'noon', 'python', 'madam'].filter((w) => [...w].reverse().join('') === w).length,
  'a-stats': () => {
    const a = [12, 45, 7, 89, 23, 56, 34, 90, 1, 67];
    return Math.max(...a) - Math.min(...a) + a.filter((x) => x % 2 === 0).length;
  },
  'a-sort': () => {
    const a = [29, 3, 71, 45, 8, 16].sort((x, y) => x - y);
    return `${a[2]},${a[3]}`;
  },
  'a-rev': () => {
    const a = range(1, 10).reverse();
    return `${a[2]} ${a[7]}`;
  },
  'a-diag': () => 1 + 5 + 9 + 3 + 7,
  'j-fruit': () => {
    const o: Record<string, number> = { apples: 3, mangoes: 5, bananas: 12 };
    o.grapes = 7;
    delete o.mangoes;
    return sum(Object.values(o));
  },
  'j-shop': () => {
    const shop: { fruits: Record<string, number>; veg: Record<string, number> } = { fruits: { apple: 40, kiwi: 25 }, veg: { onion: 30 } };
    for (const k in shop.fruits) shop.fruits[k] += 10;
    return shop.fruits.kiwi + shop.veg.onion;
  },
  'f-primes': () => sum(range(1, 1999).filter(isPrime)),
  'f-gcd': () => gcd(1071, 462) + (21 * 6) / gcd(21, 6),
  'f-tri': () => sum(range(1, 20).map((n) => (n * (n + 1)) / 2)),
  'r-fact': () => fact(12),
  'r-fib': () => fib(30),
  'r-hanoi': () => hanoi(15),
  'r-digits': () => String(digits(2n ** 50n)),
  'p-swap': () => 3 * 10 + 7,
  'p-walk': () => 5 + 10 + 15 + 20 + 25,
  'p-heap': () => sum(range(1, 50).map((i) => i * i)),
  'st-top': () => [['Asha', 88], ['Ravi', 92], ['Meera', 79]].sort((a, b) => +b[1] - +a[1])[0][0],
  'st-dist': () => (-2 - 3) ** 2 + (16 - 4) ** 2,
  'st-enum': () => 4 + 6,
  'd-count': () => {
    const m = new Map<string, number>();
    for (const c of 'bookkeeper') m.set(c, (m.get(c) ?? 0) + 1);
    const [k, n] = [...m].sort((a, b) => b[1] - a[1])[0];
    return k + n;
  },
  'd-uniq': () => new Set('the cat and the hat and the bat'.split(' ')).size,
  'd-phone': () => {
    const m = new Map([['Asha', 111], ['Ravi', 222], ['Meera', 333]]);
    m.set('Ravi', 999);
    m.delete('Asha');
    return sum([...m.values()]);
  },
  'oo-bank': () => {
    let b = 1000;
    for (const [k, x] of [['d', 500], ['w', 2000], ['w', 300]] as const) if (k === 'd') b += x; else if (x <= b) b -= x;
    return b;
  },
  'oo-rect': () => 3 * 4 + 5 * 6 + 7 * 2,
  'oo-avg': () => Math.max(sum([80, 90, 70]) / 3, sum([60, 75, 90]) / 3),
  'i-shapes': () => (Math.PI * 1 + 9 + Math.PI * 4 + 1).toFixed(2),
  'i-animals': () => ['Dog', 'Cat', 'Cat', 'Dog', 'Dog'].map((a) => (a === 'Dog' ? 'Woof' : 'Meow')).join(''),
  'i-pay': () => 30000 + 50000 * 1.2 + 25000,
  'e-div': () => {
    let ok = 0, bad = 0;
    for (const d of [5, 0, 4, 0, 10]) {
      try {
        if (!d) throw new Error('zero');
        ok += 100 / d;
      } catch {
        bad++;
      }
    }
    return `${ok} ${bad}`;
  },
  'e-age': () => [25, -3, 40, 200, 99].filter((a) => a >= 0 && a <= 150).length,
  'fi-nums': () => sum(range(1, 100).filter((i) => i % 7 === 0)),
  'fi-colors': () => 'red'.length + 'green'.length + 'blue'.length,
  'm-sqrt': () => Math.sqrt(2).toFixed(5),
  'm-circle': () => (Math.PI * 49).toFixed(2),
  'h-mapfilter': () => sum(range(1, 50).filter((x) => x % 3 === 0).map((x) => x * x)),
  'h-sortkey': () => ['banana', 'kiwi', 'apple', 'fig', 'cherry'].sort((a, b) => a.length - b.length || a.localeCompare(b)).join(','),
  'h-generic': () => `${[3, 9, 2].sort((a, b) => b - a)[0]} ${['pear', 'apple', 'plum'].sort().reverse()[0]}`,
  'dt-days': () => (Date.UTC(2026, 7, 15) - Date.UTC(2026, 0, 26)) / 864e5,
  'dt-dow': () => new Date(Date.UTC(1947, 7, 15)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
  't-sum': () => String(sum([0, 1, 2, 3].map((q) => (q * 250000 + 1 + (q + 1) * 250000) * 125000))),
  't-wait': () => Math.max(100, 200, 300),
  'dom-li': () => sum(range(1, 50).map((i) => i * i)),
  'dom-sum': () => 3 + 8 + 15 + 4 + 20,
  'ev-double': () => 2 ** 10,
  'ev-len': () => 'tutorial hell'.length,
  'ls-visits': () => 5,
  'ls-json': () => JSON.stringify({ a: [1, 2, 3], b: 'hi' }).length,
};

describe('the tasks', () => {
  const outs = allTasks().filter((t): t is OutTask => t.kind === 'out');
  it('every answer is what the program really prints', () => {
    for (const t of outs) {
      expect(REF[t.id], `no worked answer for ${t.id}`).toBeDefined();
      expect(checkAnswer(t, String(REF[t.id]())), t.id).toBe(true);
    }
    expect(Object.keys(REF).sort()).toEqual(outs.map((t) => t.id).sort());
  });
  it('every task has an id of its own, a question and a hint; pages have checks', () => {
    const ids = allTasks().map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of allTasks()) {
      expect(t.q.length, t.id).toBeGreaterThan(20);
      expect(t.hint.length, t.id).toBeGreaterThan(5);
      if (t.kind === 'page') expect(t.checks.length, t.id).toBeGreaterThan(0);
    }
    for (const x of TOPICS) expect(x.tasks.length, x.id).toBeGreaterThan(0);
  });
  it('every language has tasks to practise from its first chapter on', () => {
    for (const l of ['c', 'cpp', 'java', 'python', 'js', 'html', 'css'] as Lang[]) expect(topicsOf(l).length, l).toBeGreaterThan(6);
    expect(topicsOf('c').map((t) => t.id)).not.toContain('oop'); // C has no classes
    expect(topicsOf('css').map((t) => t.id)).not.toContain('h-tables'); // a CSS course practises CSS
    expect(topicsOf('html').map((t) => t.id)).toContain('c-flex'); // HTML courses teach CSS too
  });
});

describe('checking an answer', () => {
  const t = (a: string): OutTask => ({ id: 'x', kind: 'out', q: '', a, hint: '' });
  it("doesn't mind spaces, case, quotes or a newline at the end", () => {
    expect(checkAnswer(t('Hello, Chapterbox!'), '  hello,  chapterbox!\n')).toBe(true);
    expect(checkAnswer(t('Hello, Chapterbox!'), '"Hello, Chapterbox!"')).toBe(true);
    expect(checkAnswer(t('lairotut lleh'), 'lairotut  lleh')).toBe(true);
    expect(checkAnswer(t('16,29'), '16, 29')).toBe(true);
    expect(checkAnswer(t('Friday'), 'FRIDAY')).toBe(true);
  });
  it('takes numbers with more decimals or fewer zeros, but not wrong ones', () => {
    expect(checkAnswer(t('37'), '37.0')).toBe(true);
    expect(checkAnswer(t('37'), '37.000000')).toBe(true);
    expect(checkAnswer(t('25.71'), '25.707963')).toBe(true);
    expect(checkAnswer(t('2969.05'), '2969.049999999')).toBe(true);
    expect(checkAnswer(t('2969.05'), '2969.1')).toBe(false);
    expect(checkAnswer(t('37'), '36.6')).toBe(false);
    expect(checkAnswer(t('55 2'), '55.0 2')).toBe(true);
    expect(checkAnswer(t('55 2'), '55')).toBe(false);
    expect(checkAnswer(t('107'), '−107')).toBe(false);
    expect(checkAnswer(t('1036231'), '')).toBe(false);
  });
});

describe('which task a chapter gets', () => {
  it('knows the language of every programming starter, and nothing else', () => {
    for (const s of examOf('code')!.subjects) for (const o of s.options) for (const l of o.lists) expect(langOfCourse(l.id), o.id).not.toBeNull();
    expect(langOfCourse(optionById('harry-cpp')!.lists[0].id)).toBe('cpp');
    expect(langOfCourse(optionById('fcc-python')!.lists[0].id)).toBe('python');
    expect(langOfCourse('PLxyGaR3hEy3gYPGsrnKx-XAi3yV6rocEx')).toBeNull(); // JEE physics
    for (const s of examOf('ece')!.subjects) for (const o of s.options) for (const l of o.lists) expect(langOfCourse(l.id), o.id).toBeNull(); // no 🧩 tasks
    expect(langOfCourse('dQw4w9WgXcQ')).toBeNull();
  });
  it('reads the topic from the title: the most advanced one it names', () => {
    const top = (x: string, l: Lang) => topicOf(x, l)?.id ?? null;
    expect(top('Chapter 5 - Functions & Recursion', 'c')).toBe('recursion');
    expect(top('Chapter 2 - Instructions & Operators', 'c')).toBe('ops');
    expect(top('Chapter 8: Strings in C (Standard String Library Functions)', 'c')).toBe('strings');
    expect(top('Chapter 7: Arrays in C (1D, 2D Arrays & Pointer Arithmetic)', 'c')).toBe('pointers');
    expect(top('C++ Tutorial for Beginners in Hindi #1', 'cpp')).toBe(null);
    expect(top('Setting Up VS Code for C', 'cpp')).toBe('basics');
    expect(top('46.method overriding ♻️', 'java')).toBe('inherit');
    expect(top('The Math Class', 'java')).toBe('ops');
    expect(top('Prevent Object Mutation', 'js')).toBe('objs');
    expect(top('17 Object-Oriented Programming', 'js')).toBe('oop');
    expect(top('Chapter 3: Creating an SEO-Friendly Page Layout (Header, Main, Footer, Div, Span)', 'html')).toBe('h-layout');
    expect(top('14.Introduction to CSS', 'html')).toBe('c-basics');
    expect(top('Chapter 6: CSS Flexbox Complete Guide', 'css')).toBe('c-flex');
  });
  it('gives every chapter of every programming course a task, most of them from its own title', () => {
    for (const [id, titles] of Object.entries(FX)) {
      const lang = langOfCourse(id)!;
      const ts = titles.split(' | ');
      const named = ts.filter((x) => topicOf(x, lang)).length;
      expect(named / ts.length, id).toBeGreaterThanOrEqual(0.5);
      const s = emptyStore();
      const v: Video = { id: 'v1', ytId: id, title: id, chapters: ts.map((t, i) => ({ start: i * 600, title: t })), done: {}, notes: {}, duration: ts.length * 600 };
      s.videos.push(v);
      const got = assign(s, [v], lang);
      expect(got.size, id).toBe(ts.length);
      for (const p of parts(s, v)) expect(got.get(`v1:${p.key}`)?.task, `${id} ${p.title}`).toBeTruthy();
    }
  });
  it('a chapter naming no topic practises the one before it; chapters on one topic take turns through its tasks', () => {
    const s = emptyStore();
    const ts = ['Introduction', 'Loops', 'Loops practice set', 'Number Guessing Game', 'Arrays'];
    const v: Video = { id: 'v1', ytId: 'irqbmMNs2Bo', title: 'C', chapters: ts.map((t, i) => ({ start: i * 600, title: t })), done: {}, notes: {}, duration: 3000 };
    s.videos.push(v);
    const got = [...assign(s, [v], 'c').values()].map((a) => `${a.topic.id}/${a.task.id}`);
    expect(got).toEqual(['basics/b-hello', 'loops/l-35', 'loops/l-primes', 'loops/l-stars', 'arrays/a-stats']);
  });
  it('a course whose parts name nothing ("Part 3") follows the topics by how far in the part is', () => {
    const s = emptyStore();
    const v: Video = { id: 'v1', ytId: 'HcOc7P5BMi4', title: 'HTML', chapters: [0, 1, 2, 3].map((i) => ({ start: i * 1800, title: `Part ${i + 1}` })), done: {}, notes: {}, duration: 7200 };
    s.videos.push(v);
    const got = [...assign(s, [v], 'html').values()].map((a) => a.topic.id);
    expect(got[0]).toBe('h-basics');
    expect(new Set(got).size).toBe(4);
  });
});

// ---------------- a chapter is done once its task is solved ----------------
function codeStore(): { s: Store; v: Video } {
  const s = emptyStore();
  const C = optionById('apna-c')!.lists[0];
  addStarter(s, C, { p: { id: C.id, t: 'C' }, v: [{ y: C.id, t: 'C Language Tutorial', d: 3600, c: [[0, 'Introduction'], [600, 'Chapter 4 - Loop Control Statements'], [1800, 'Chapter 7 - Arrays']] }] }, 'code', 1_000);
  return { s, v: s.videos[0] };
}
const K = '2026-12-09';

describe('done only when solved', () => {
  it('knows a starter video is C, and each of its chapters has a task', () => {
    const { s, v } = codeStore();
    expect(langOf(s, v)).toBe('c');
    const ps = parts(s, v);
    expect(practiceFor(s, v, ps[1])!.topic.id).toBe('loops');
    expect(needsPractice(s, v, ps[1])).toBe(true);
  });
  it('watching to the end (or ticking) leaves it to do until the task is solved', () => {
    const { s, v } = codeStore();
    const p = parts(s, v)[1];
    (v.reach ??= {})[p.key] = 1200;
    expect(watchedOnly(s, v, p)).toBe(true);
    expect(finishPart(s, v, p, K)).toBe(false);
    expect(v.done[p.key]).toBeUndefined();
    expect(statDay(s, K).c ?? 0).toBe(0);
    solve(s, v, p, 'l-35', K);
    expect(v.done[p.key]).toBe(true);
    expect(solved(v, p)).toBe(true);
    expect(statDay(s, K).c).toBe(1); // the chapter counts on the day you solved it
    expect(watchedOnly(s, v, p)).toBe(false);
  });
  it('solving first (you already knew it) finishes it too, and unticking keeps the solve', () => {
    const { s, v } = codeStore();
    const p = parts(s, v)[2];
    solve(s, v, p, 'a-stats', K);
    expect(v.done[p.key]).toBe(true);
    setDone(s, v, p, false, K);
    expect(needsPractice(s, v, p)).toBe(false);
    expect(finishPart(s, v, p, K)).toBe(true);
  });
  it('chapters ticked before practice came keep their tick', () => {
    const { s, v } = codeStore();
    const p = parts(s, v)[0];
    v.done[p.key] = true;
    expect(needsPractice(s, v, p)).toBe(false);
  });
  it('practice can be turned off in Settings, and other courses never have it', () => {
    const { s, v } = codeStore();
    const p = parts(s, v)[1];
    s.settings.practice = false;
    expect(practiceFor(s, v, p)).toBeNull();
    expect(finishPart(s, v, p, K)).toBe(true);
    const o = emptyStore();
    const jee = { id: 'v2', ytId: 'wE0xrUuJLnk', title: 'Gravitation', chapters: [], done: {}, notes: {}, duration: 3600 } as Video;
    o.videos.push(jee);
    expect(practiceFor(o, jee, parts(o, jee)[0])).toBeNull();
    expect(finishPart(o, jee, parts(o, jee)[0], K)).toBe(true);
  });
});
