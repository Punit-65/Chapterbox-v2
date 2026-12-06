// 🧠 Help from Claude, on Cloudflare (functions/api/ai.ts): quiz questions for a chapter, and topic names for the equal
// parts of a lecture. It asks with the site's Anthropic API key (ANTHROPIC_API_KEY, a Secret in the Pages project's
// settings, never sent to browsers), and only for signed-in people the site's owner allows (AI_USERS), because each
// answer costs a little of that key's credit. The function builds the requests itself: browsers send only the
// chapter's details, so the key can't be used for anything else. A port of chapterbox/ai.py.
// Relative imports only: Cloudflare bundles this file without the app's "@/" paths.
/* eslint-disable @typescript-eslint/no-explicit-any */
import Anthropic from '@anthropic-ai/sdk';
import {
  cut, MAX_TX_CHARS, MODEL, NAMES_SCHEMA, NAMES_SYSTEM, namesPrompt, QUIZ_SCHEMA, QUIZ_SYSTEM, quizPrompt, readNames, readQuiz, type Question,
} from './ai';

type Fetch = typeof fetch;

/** Claude couldn't answer (a bad key, out of credit, no connection…). The message is fit to show. */
export class AIError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

/** One request with a JSON answer that must match `schema`. `f` and `retries` are for tests. */
export async function ask(key: string, system: string, prompt: string, schema: Record<string, unknown>, maxTokens = 4000, f?: Fetch, retries = 2): Promise<any> {
  const client = new Anthropic({ apiKey: key, timeout: 90_000, maxRetries: retries, ...(f ? { fetch: f } : {}) });
  const req = {
    model: MODEL, max_tokens: maxTokens, system, messages: [{ role: 'user' as const, content: prompt }],
    output_config: { effort: 'low' as const, format: { type: 'json_schema' as const, schema } },
  };
  let r: Anthropic.Message | Anthropic.Beta.BetaMessage;
  try {
    try { // if Claude declines a question, the API asks another model by itself (fallbacks)
      r = await client.beta.messages.create({ ...req, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    } catch (e) {
      if (!(e instanceof Anthropic.BadRequestError)) throw e;
      r = await client.messages.create(req); // an account without that option: ask the plain way
    }
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new AIError('The Anthropic API key in the Cloudflare settings was refused');
    if (e instanceof Anthropic.PermissionDeniedError) throw new AIError("The Anthropic API key isn't allowed to do this");
    if (e instanceof Anthropic.RateLimitError) throw new AIError('Claude is busy right now (rate limit). Try again in a minute', 429);
    if (e instanceof Anthropic.APIConnectionError) throw new AIError("Couldn't reach Claude. Try again in a minute");
    if (e instanceof Anthropic.APIError) throw new AIError(`Claude had a problem (${e.status}). Try again later`);
    throw e;
  }
  if (r.stop_reason === 'refusal') throw new AIError('Claude declined this one');
  let text = '';
  for (const b of r.content)
    if (b.type === 'text') {
      text = b.text;
      break;
    }
  try {
    return JSON.parse(text);
  } catch {
    throw new AIError('Claude gave an answer I could not read. Try again');
  }
}

const str = (x: unknown, n: number) => cut(typeof x === 'string' ? x : '', n);

/** 5 questions on a chapter, from what the browser sent (each piece cut to a sensible length). */
export async function quiz(key: string, b: any, f?: Fetch, retries?: number): Promise<Question[]> {
  const others = (Array.isArray(b?.others) ? b.others : []).slice(0, 40).map((x: unknown) => str(x, 200)).filter(Boolean);
  const ask1 = { course: str(b?.course, 300), lecture: str(b?.lecture, 300), chapter: str(b?.chapter, 300), others, notes: str(b?.notes, 6000), transcript: str(b?.transcript, MAX_TX_CHARS) };
  const qs = readQuiz(await ask(key, QUIZ_SYSTEM, quizPrompt(ask1), QUIZ_SCHEMA, 4000, f, retries));
  if (!qs.length) throw new AIError('Claude gave no usable questions. Try again');
  return qs;
}

/** A topic name for each part, from what is said in it ({start, text} per part, in order). Null when Claude didn't
 *  give one name per part. */
export async function names(key: string, b: any, f?: Fetch, retries?: number): Promise<string[] | null> {
  const raw = Array.isArray(b?.parts) ? b.parts.slice(0, 200) : [];
  if (raw.length < 2) throw new AIError('There are no parts to name', 400);
  const per = Math.max(2000, Math.floor(MAX_TX_CHARS / raw.length));
  const parts = raw.map((p: any) => ({ start: Math.max(0, Math.trunc(Number(p?.start) || 0)), text: str(p?.text, per) }));
  return readNames(await ask(key, NAMES_SYSTEM, namesPrompt(str(b?.title, 300), parts), NAMES_SCHEMA, 2000, f, retries), parts.length);
}

export type Env = {
  ANTHROPIC_API_KEY?: string;
  AI_USERS?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
};

/** AI_USERS: the email addresses (or Supabase user ids) that may use Claude, separated by commas or spaces; * for
 *  everyone signed in. An email counts only once it is confirmed (Google sign-in confirms it). */
export function allowed(list: string | undefined, user: any): boolean {
  const want = (list || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (want.includes('*')) return true;
  const email = typeof user?.email === 'string' && (user.email_confirmed_at || user.confirmed_at) ? user.email.trim().toLowerCase() : '';
  return want.some((w) => (email && w === email) || w === String(user?.id || '').toLowerCase());
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const MAX_BODY = 300_000;

/** GET /api/ai: may you use it? ({ok: true}, or an error: 'no-key' 501, 'Sign in first' 401, 'not-allowed' 403).
 *  POST /api/ai {do: 'quiz', course, lecture, chapter, others, notes, transcript} → {questions};
 *  {do: 'names', title, parts: [{start, text}]} → {names} (null when Claude couldn't name them). */
export async function handleAI(request: Request, env: Env, f?: Fetch, retries?: number): Promise<Response> {
  const key = (env.ANTHROPIC_API_KEY || '').trim();
  if (!key) return json({ error: 'no-key' }, 501);
  const sbUrl = env.NEXT_PUBLIC_SUPABASE_URL, sbKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!sbUrl || !sbKey) return json({ error: 'The site’s settings are missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY' }, 503);
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Sign in first' }, 401);
  const who = await (f ?? fetch)(`${sbUrl.replace(/\/+$/, '')}/auth/v1/user`, { headers: { apikey: sbKey, authorization: `Bearer ${token}` } });
  if (!who.ok) return json({ error: 'Sign in first' }, 401);
  const user = await who.json().catch(() => null);
  if (!allowed(env.AI_USERS, user)) return json({ error: 'not-allowed', email: typeof user?.email === 'string' ? user.email : '' }, 403);
  if (request.method === 'GET') return json({ ok: true });
  if (request.method !== 'POST') return json({ error: 'Use GET or POST' }, 405);
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY) return json({ error: 'That is too much to send to Claude' }, 413);
  let b: any;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ error: 'That is too much to send to Claude' }, 413);
    b = JSON.parse(text);
  } catch {
    return json({ error: 'That request isn’t JSON' }, 400);
  }
  try {
    if (b?.do === 'quiz') return json({ questions: await quiz(key, b, f, retries) });
    if (b?.do === 'names') return json({ names: await names(key, b, f, retries) });
    return json({ error: 'Ask for a quiz or for names' }, 400);
  } catch (e) {
    if (e instanceof AIError) return json({ error: e.message }, e.status);
    console.error('asking Claude failed', e);
    return json({ error: 'Something went wrong asking Claude. Try again' }, 500);
  }
}
