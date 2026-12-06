// The browser's side of 🧠 Help from Claude (Claude is asked on Cloudflare: lib/aiapi.ts): whether this site may ask
// Claude for you, the subtitles the 📥 bookmark brought, and the two requests. Port of the Claude parts of
// chapterbox/ui/state.py.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { cleanTranscript, isAutoSplit, partTexts, readQuiz, type Question, type QuizAsk, type Tx } from './ai';
import type { Store, Video } from './model';
import { supabase } from './supabase';

// ---------------- subtitles: only while the site is open in this tab, never in your saved data (too big) ----------------
const TX_KEY = 'chapterbox:tx';
let txs: Record<string, Tx> | null = null;
function transcripts(): Record<string, Tx> {
  if (!txs) {
    txs = {};
    try {
      for (const [y, t] of Object.entries(JSON.parse(sessionStorage.getItem(TX_KEY) || '{}') || {})) {
        const c = cleanTranscript(t);
        if (c.length) txs[y] = c;
      }
    } catch {
      /* none yet */
    }
  }
  return txs;
}

/** Remember the subtitles that came with the 📥 bookmark ({YouTube id: [[seconds, text], …]}). Returns the ids that had some. */
export function keepTranscripts(got: unknown): string[] {
  const all = transcripts(), ids: string[] = [];
  for (const [y, t] of Object.entries(got && typeof got === 'object' ? got : {})) {
    const c = cleanTranscript(t);
    if (c.length) {
      all[y] = c;
      ids.push(y);
    }
  }
  if (ids.length)
    try {
      sessionStorage.setItem(TX_KEY, JSON.stringify(all)); // so a reload of this tab keeps them
    } catch {
      /* too big for the tab's storage: kept until the page is left */
    }
  return ids;
}
export const transcriptOf = (ytId: string): Tx | undefined => transcripts()[ytId];

/** On signing out: nothing of what you looked at stays behind. */
export function forgetTranscripts() {
  txs = {};
  try {
    sessionStorage.removeItem(TX_KEY);
  } catch {
    /* no storage */
  }
}

// ---------------- may this site ask Claude for you? (asked once a visit) ----------------
export type AiState = {
  state: 'checking' | 'on' | 'no-key' | 'not-allowed' | 'signed-out' | 'no-site' | 'off';
  email?: string;
};
let status: { uid: string; p: Promise<AiState> } | null = null;

async function token(): Promise<string | undefined> {
  return (await supabase()?.auth.getSession())?.data.session?.access_token;
}
const auth = (t?: string): Record<string, string> => (t ? { authorization: `Bearer ${t}` } : {});

async function check(): Promise<AiState> {
  try {
    const r = await fetch('/api/ai', { headers: auth(await token()) });
    const j: any = await r.json().catch(() => ({}));
    if (r.ok && j.ok) return { state: 'on' };
    if (r.status === 501 && j.error === 'no-key') return { state: 'no-key' };
    if (r.status === 403 && j.error === 'not-allowed') return { state: 'not-allowed', email: String(j.email || '') };
    if (r.status === 401) return { state: 'signed-out' };
    if (r.status === 503) return { state: 'no-site' };
  } catch {
    /* offline */
  }
  return { state: 'off' }; // also `npm run dev`, which has no Cloudflare functions
}

/** Whether Claude can help this person here. The answer is kept for the visit, except 'off' (asked again next time). */
export function aiStatus(uid: string): Promise<AiState> {
  if (status?.uid !== uid) {
    const p = check();
    status = { uid, p };
    void p.then((a) => {
      if (a.state === 'off' && status?.p === p) status = null;
    });
  }
  return status.p;
}

async function call(body: object): Promise<any> {
  let r: Response;
  try {
    r = await fetch('/api/ai', { method: 'POST', headers: { 'content-type': 'application/json', ...auth(await token()) }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Couldn't reach this site. Check the internet connection");
  }
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok)
    throw new Error(j.error === 'no-key' ? 'This site has no Anthropic API key yet'
      : j.error === 'not-allowed' ? "Claude isn't turned on for your account on this site"
      : j.error || `Something went wrong (${r.status}). Try again`);
  return j;
}

/** 5 questions on a chapter. Throws an Error whose message is fit to show. */
export async function askQuiz(a: QuizAsk): Promise<Question[]> {
  const qs = readQuiz(await call({ do: 'quiz', ...a }));
  if (!qs.length) throw new Error('Claude gave no usable questions. Try again');
  return qs;
}

// ---------------- 🏷 topic names for lectures split into equal parts ----------------
export type Named = Record<string, { starts: number[]; names: string[] }>;

/** Topic names for the parts of these lectures, from what is said in each part: only lectures split into equal parts
 *  whose subtitles came with the 📥 bookmark, 4 at a time. Returns the names by lecture id, and what went wrong. */
export async function nameParts(videos: Video[], workers = 4): Promise<{ named: Named; problems: string[] }> {
  const queue = videos.filter((v) => isAutoSplit(v) && transcriptOf(v.ytId));
  const named: Named = {}, problems: string[] = [];
  const one = async (v: Video) => {
    const chs = [...v.chapters].sort((a, b) => a.start - b.start);
    const texts = partTexts(chs, transcriptOf(v.ytId)!, v.duration);
    if (!texts) return; // too little is said in its parts to go by
    try {
      const j = await call({ do: 'names', title: v.title, parts: chs.map((c, i) => ({ start: c.start, text: texts[i] })) });
      if (Array.isArray(j.names) && j.names.length === chs.length) named[v.id] = { starts: chs.map((c) => c.start), names: j.names.map(String) };
    } catch (e) {
      problems.push((e as Error).message);
    }
  };
  await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, async () => {
    for (let v = queue.shift(); v; v = queue.shift()) await one(v);
  }));
  return { named, problems };
}

/** Put the names on the parts. Only the titles change: the starts, and so what you did and your notes, stay. A
 *  lecture whose parts changed in the meantime is left alone. Returns how many lectures got names. */
export function applyNames(s: Store, named: Named): number {
  let n = 0;
  for (const [id, { starts, names }] of Object.entries(named)) {
    const v = s.videos.find((x) => x.id === id);
    const chs = v && isAutoSplit(v) ? [...v.chapters].sort((a, b) => a.start - b.start) : [];
    if (!chs.length || chs.length !== starts.length || chs.some((c, i) => c.start !== starts[i])) continue;
    chs.forEach((c, i) => (c.title = names[i]));
    n++;
  }
  return n;
}

/** What to add to the message about it. */
export const namedNote = (n: number, problems: string[]) =>
  (n ? ` 🏷 Named the parts of ${n} lecture${n !== 1 ? 's' : ''} by topic.` : '') + (problems.length ? ` (🏷 Topic names: ${problems[0]}.)` : '');
