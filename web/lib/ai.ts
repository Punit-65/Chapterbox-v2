// 🧠 Help from Claude, the parts the browser and the Cloudflare function (lib/aiapi.ts) share: what is said in a
// lecture (the subtitles the 📥 bookmark brings), the words of the two requests, and checking Claude's answers. A port
// of chapterbox/ai.py. Relative imports only and no network here: Cloudflare bundles this file too.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { fmt } from './model';

export const MODEL = 'claude-opus-5-5';
export const PART_RE = /^Part \d+$/;
export const MAX_TX_CHARS = 60_000; // transcript text sent for one lecture (about 1.5 hours of speech)

/** What is said in a lecture: (seconds, text) pairs, in order. */
export type Tx = [number, string][];
export type Question = { q: string; choices: string[]; answer: number; why: string };

/** The first n characters, without cutting an emoji in half. */
export function cut(s: string, n: number): string {
  if (s.length <= n) return s;
  const c = s.charCodeAt(n - 1);
  return s.slice(0, c >= 0xd800 && c <= 0xdbff ? n - 1 : n);
}
const words = (s: string) => s.split(/\s+/).filter(Boolean).join(' ');

// ---------------- transcripts (from the 📥 bookmark; kept only while the site is open) ----------------
/** [[seconds, text], ...] from the bookmark → sorted (seconds, text) pairs, junk left out. */
export function cleanTranscript(tx: unknown): Tx {
  const out: Tx = [];
  for (const x of Array.isArray(tx) ? tx : [])
    if (Array.isArray(x) && x.length >= 2 && typeof x[0] === 'number' && Number.isFinite(x[0]) && typeof x[1] === 'string' && x[1].trim())
      out.push([Math.max(0, Math.trunc(x[0])), cut(words(x[1]), 2000)]);
  return out.sort((a, b) => a[0] - b[0]);
}

export function transcriptBetween(tx: Tx, a: number, b: number | null | undefined, limit = MAX_TX_CHARS): string {
  return cut(tx.filter(([s]) => s >= a && (b == null || s < b)).map(([, t]) => t).join(' '), limit);
}

// ---------------- 🏷 topic names for split parts ----------------
export const NAMES_SYSTEM = "You name the parts of a recorded lecture for a student's study app. Each name is 2 to 6 words, says the main topic "
  + "taught in that part, in the lecture's own terms, and in English even if the lecture mixes languages. No numbering, "
  + 'no quotes, no "Part", no "Introduction to" unless it really is an introduction.';
export const NAMES_SCHEMA = {
  type: 'object', properties: { names: { type: 'array', items: { type: 'string' } } }, required: ['names'], additionalProperties: false,
};

/** Split into equal parts ("Part 1", "Part 2", …), so its parts can get topic names. */
export const isAutoSplit = (v: { chapters?: { title?: string }[] | null }) =>
  (v.chapters?.length ?? 0) > 1 && v.chapters!.every((c) => PART_RE.test(c.title || ''));

/** What is said in each part (parts in order of start), each cut to its share of the text Claude gets. Null when
 *  too little is said to go by: then the parts keep their names and Claude isn't asked. */
export function partTexts(chapters: { start: number }[], tx: Tx, duration?: number | null): string[] | null {
  const chs = [...chapters].sort((a, b) => a.start - b.start);
  const per = Math.max(2000, Math.floor(MAX_TX_CHARS / Math.max(1, chs.length)));
  const texts = chs.map((c, i) => transcriptBetween(tx, c.start, i + 1 < chs.length ? chs[i + 1].start : duration, per));
  return texts.filter((t) => t.length > 80).length < texts.length / 2 ? null : texts;
}

export function namesPrompt(title: string, parts: { start: number; text: string }[]): string {
  return `Lecture: ${title}\n\n`
    + parts.map((p, i) => `<part n="${i + 1}" from="${fmt(p.start)}">\n${p.text || '(nothing said)'}\n</part>`).join('\n\n')
    + `\n\nGive exactly ${parts.length} names, one per part, in order.`;
}

const trim = (s: string, chars: string) => {
  let a = 0, b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
};

/** Claude's answer → one clean name per part, or null when it didn't give exactly that. */
export function readNames(out: any, n: number): string[] | null {
  const names = (Array.isArray(out?.names) ? out.names : []).map((x: unknown) => cut(trim(words(String(x)), ' "\'.'), 80));
  return names.length === n && names.every(Boolean) ? names : null;
}

// ---------------- 🧠 quiz questions for a chapter ----------------
export const QUIZ_SYSTEM = 'You write short multiple-choice quizzes that check whether a student understood one chapter of a lecture they just '
  + 'watched. Ask about ideas, not trivia like who said what or at what minute. Each question has 4 choices with exactly one '
  + 'correct, plausible wrong choices, and a one or two sentence explanation of the right answer. Use only what the material '
  + 'covers. Write in English.';
export const QUIZ_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['questions'], properties: { questions: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['q', 'choices', 'answer', 'why'],
    properties: { q: { type: 'string' }, choices: { type: 'array', items: { type: 'string' } }, answer: { type: 'integer' }, why: { type: 'string' } },
  } } },
};

export type QuizAsk = { course: string; lecture: string; chapter: string; others: string[]; notes?: string; transcript?: string };

export function quizPrompt({ course, lecture, chapter, others, notes = '', transcript = '' }: QuizAsk, n = 5): string {
  const parts = [`Course: ${course}`, `Lecture: ${lecture}`, `This chapter: ${chapter}`];
  if (others.length) parts.push('Other chapters of the lecture (for context, do not ask about them): ' + others.slice(0, 40).join('; '));
  if (transcript) parts.push(`<transcript>\n${cut(transcript, MAX_TX_CHARS)}\n</transcript>`);
  if (notes.trim()) parts.push(`<my_notes>\n${cut(notes.trim(), 6000)}\n</my_notes>`);
  if (!transcript) parts.push('There is no transcript: ask about what a chapter with this title in this lecture normally teaches.');
  parts.push(`Write ${n} questions.`);
  return parts.join('\n\n');
}

/** Claude's answer → the usable questions (2 to 6 choices, the right one among them), at most n. */
export function readQuiz(out: any, n = 5): Question[] {
  const qs: Question[] = [];
  for (const x of Array.isArray(out?.questions) ? out.questions : []) {
    const ch = (Array.isArray(x?.choices) ? x.choices : []).map((c: unknown) => String(c).trim()).filter(Boolean);
    const a = x?.answer, q = String(x?.q || '').trim();
    if (q && ch.length >= 2 && ch.length <= 6 && Number.isInteger(a) && a >= 0 && a < ch.length)
      qs.push({ q, choices: ch, answer: a, why: String(x?.why || '').trim() });
  }
  return qs.slice(0, n);
}

/** A quiz question as a flashcard: the question on the front, the right answer and why on the back. */
export const asCard = (x: Question) => ({ q: x.q, a: x.choices[x.answer] + (x.why ? `\n\n${x.why}` : '') });
