// The Cloudflare function that asks Claude, against a pretend Anthropic API and a pretend Supabase (so it runs offline
// and costs nothing). It goes through the real Anthropic SDK, so the requests here are the ones Claude would get.
import { describe, expect, it } from 'vitest';
import { onRequest } from '../functions/api/ai';
import { MODEL, NAMES_SCHEMA, NAMES_SYSTEM, QUIZ_SCHEMA, QUIZ_SYSTEM } from '@/lib/ai';
import { allowed, handleAI } from '@/lib/aiapi';

type Call = { url: string; headers: Headers; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
type Reply = { status?: number; json?: unknown; text?: string; throws?: boolean };

const message = (text: string, stop = 'end_turn') => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: MODEL, content: [{ type: 'text', text }], stop_reason: stop, stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 10 },
});
const QUESTIONS = {
  questions: [
    ...Array.from({ length: 5 }, (_, i) => ({ q: `Question ${i}?`, choices: ['A', 'B', 'C', 'D'], answer: i % 4, why: `Because ${i}.` })),
    { q: 'Broken', choices: ['only one'], answer: 3, why: '' },
  ],
};

/** Supabase knows the token "good" (me@example.com) and "other"; Claude answers with `replies`, one per request. */
function fake(replies: Reply[], calls: Call[] = []) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);
    if (url.endsWith('/auth/v1/user')) {
      const who = { 'Bearer good': { id: 'u1', email: 'Me@Example.com', email_confirmed_at: '2026-01-01T00:00:00Z' }, 'Bearer other': { id: 'u2', email: 'other@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' } }[headers.get('authorization') || ''];
      return new Response(JSON.stringify(who || { msg: 'bad jwt' }), { status: who ? 200 : 401 });
    }
    calls.push({ url, headers, body: JSON.parse(String(init?.body)) });
    const r = replies.shift() ?? { status: 500, json: { type: 'error', error: { type: 'api_error', message: 'no reply left' } } };
    if (r.throws) throw new TypeError('fetch failed');
    return new Response(r.text ?? JSON.stringify(r.json), { status: r.status ?? 200, headers: { 'content-type': 'application/json', 'request-id': 'req_1' } });
  }) as typeof fetch;
}
const env = { ANTHROPIC_API_KEY: 'sk-ant-test', AI_USERS: 'me@example.com', NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' };
const QUIZ = { do: 'quiz', course: 'Calculus', lecture: 'Lecture 1', chapter: 'Limit laws', others: ['Intro', 'Examples'], notes: 'sum rule!', transcript: 'the sum rule says' };
const req = (body?: unknown, token = 'good', method = body === undefined ? 'GET' : 'POST') =>
  new Request('https://chapterbox.pages.dev/api/ai', {
    method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
const run = async (r: Request, replies: Reply[] = [], calls: Call[] = [], e: Record<string, string> = env) => {
  const res = await handleAI(r, e, fake(replies, calls), 0);
  return { status: res.status, j: await res.json() };
};

describe('who may use it', () => {
  it('is off without a key, and says so', async () => {
    expect(await run(req(), [], [], { ...env, ANTHROPIC_API_KEY: ' ' })).toEqual({ status: 501, j: { error: 'no-key' } });
    const res = await onRequest({ request: req(), env: {} });
    expect(res.status).toBe(501);
  });
  it('needs the site’s Supabase settings and a signed-in person', async () => {
    expect((await run(req(), [], [], { ANTHROPIC_API_KEY: 'k' })).status).toBe(503);
    expect(await run(req(undefined, ''))).toEqual({ status: 401, j: { error: 'Sign in first' } });
    expect(await run(req(undefined, 'forged'))).toEqual({ status: 401, j: { error: 'Sign in first' } });
  });
  it('only for the accounts in AI_USERS', async () => {
    expect(await run(req())).toEqual({ status: 200, j: { ok: true } });
    expect(await run(req(undefined, 'other'))).toEqual({ status: 403, j: { error: 'not-allowed', email: 'other@example.com' } });
    expect((await run(req(undefined, 'other'), [], [], { ...env, AI_USERS: 'me@example.com, other@example.com' })).status).toBe(200);
    expect((await run(req(undefined, 'other'), [], [], { ...env, AI_USERS: '*' })).status).toBe(200);
    expect((await run(req(), [], [], { ...env, AI_USERS: '' })).status).toBe(403);
  });
  it('compares emails without caring about capitals, and only confirmed ones', () => {
    expect(allowed(' ME@example.com ;x@y.z', { email: 'me@EXAMPLE.com', email_confirmed_at: 't' })).toBe(true);
    expect(allowed('me@example.com', { email: 'me@example.com', email_confirmed_at: null })).toBe(false);
    expect(allowed('me@example.com', { email: 'me@example.com', confirmed_at: 't' })).toBe(true);
    expect(allowed('u-123', { id: 'U-123' })).toBe(true);
    expect(allowed(undefined, { email: 'me@example.com', email_confirmed_at: 't' })).toBe(false);
    expect(allowed('me@example.com', null)).toBe(false);
  });
});

describe('🧠 quiz', () => {
  it('asks Claude the way chapterbox/ai.py does, and keeps the usable questions', async () => {
    const calls: Call[] = [];
    const { status, j } = await run(req(QUIZ), [{ json: message(JSON.stringify(QUESTIONS)) }], calls);
    expect(status).toBe(200);
    expect(j.questions).toHaveLength(5);
    expect(j.questions[1]).toEqual({ q: 'Question 1?', choices: ['A', 'B', 'C', 'D'], answer: 1, why: 'Because 1.' });
    expect(calls).toHaveLength(1);
    const [c] = calls;
    expect(c.url).toBe('https://api.anthropic.com/v1/messages');
    expect(c.headers.get('authorization')).toBe('Bearer sk-ant-test');
    expect(c.headers.get('anthropic-beta')).toBe('server-side-fallback-2026-07-01');
    expect(c.body).toEqual({
      model: 'claude-opus-5-5', max_tokens: 4000, system: QUIZ_SYSTEM, fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: QUIZ_SCHEMA } },
      messages: [{ role: 'user', content: expect.stringContaining('This chapter: Limit laws') }],
    });
    expect(c.body.messages[0].content).toContain('<transcript>\nthe sum rule says\n</transcript>');
    expect(c.body.messages[0].content).toContain('<my_notes>\nsum rule!\n</my_notes>');
    expect(c.body).not.toHaveProperty('thinking');
  });
  it('cuts what the browser sends to sensible lengths', async () => {
    const calls: Call[] = [];
    await run(req({ ...QUIZ, chapter: 'c'.repeat(1000), others: Array(100).fill('o'), transcript: 't'.repeat(100_000), notes: 7 }), [{ json: message(JSON.stringify(QUESTIONS)) }], calls);
    const p: string = calls[0].body.messages[0].content;
    expect(p).toContain(`This chapter: ${'c'.repeat(300)}\n`);
    expect(p.match(/; o/g)).toHaveLength(39);
    expect(p).toContain(`<transcript>\n${'t'.repeat(60_000)}\n</transcript>`);
    expect(p).not.toContain('<my_notes>');
  });
  it('asks the plain way when the account has no fallbacks', async () => {
    const calls: Call[] = [];
    const bad = { status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'fallbacks: unknown' } } };
    const { status } = await run(req(QUIZ), [bad, { json: message(JSON.stringify(QUESTIONS)) }], calls);
    expect(status).toBe(200);
    expect(calls.map((c) => [c.url, c.headers.get('anthropic-beta'), c.body.fallbacks])).toEqual([
      ['https://api.anthropic.com/v1/messages', 'server-side-fallback-2026-07-01', 'default'],
      ['https://api.anthropic.com/v1/messages', null, undefined],
    ]);
    expect(calls[1].body.output_config).toEqual(calls[0].body.output_config);
  });
  it('says what went wrong in words', async () => {
    const err = (status: number, type: string) => ({ status, json: { type: 'error', error: { type, message: 'x' } } });
    const said = async (replies: Reply[]) => (await run(req(QUIZ), replies)).j.error;
    expect(await said([err(401, 'authentication_error')])).toBe('The Anthropic API key in the Cloudflare settings was refused');
    expect(await said([err(403, 'permission_error')])).toBe("The Anthropic API key isn't allowed to do this");
    expect(await said([err(429, 'rate_limit_error')])).toBe('Claude is busy right now (rate limit). Try again in a minute');
    expect(await said([err(529, 'overloaded_error')])).toBe('Claude had a problem (529). Try again later');
    expect(await said([err(400, 'invalid_request_error'), err(400, 'invalid_request_error')])).toBe('Claude had a problem (400). Try again later');
    expect(await said([{ throws: true }])).toBe("Couldn't reach Claude. Try again in a minute");
    expect(await said([{ json: message('', 'refusal') }])).toBe('Claude declined this one');
    expect(await said([{ json: message('{"questions": [') }])).toBe('Claude gave an answer I could not read. Try again');
    expect(await said([{ json: message('{"questions": []}') }])).toBe('Claude gave no usable questions. Try again');
    expect((await run(req(QUIZ), [err(429, 'rate_limit_error')])).status).toBe(429);
  });
});

describe('🏷 topic names', () => {
  const parts = [0, 1200, 2400, 3600].map((start, i) => ({ start, text: `words about topic ${i}` }));
  it('names each part from what is said in it', async () => {
    const calls: Call[] = [];
    const { status, j } = await run(req({ do: 'names', title: 'Continuity', parts }), [{ json: message('{"names": ["Topic 0", "Topic 1", "Topic 2", "Topic 3."]}') }], calls);
    expect({ status, j }).toEqual({ status: 200, j: { names: ['Topic 0', 'Topic 1', 'Topic 2', 'Topic 3'] } });
    expect(calls[0].body).toMatchObject({ max_tokens: 2000, system: NAMES_SYSTEM, output_config: { effort: 'low', format: { type: 'json_schema', schema: NAMES_SCHEMA } } });
    expect(calls[0].body.messages[0].content).toContain('Lecture: Continuity\n\n<part n="1" from="0:00">\nwords about topic 0\n</part>');
    expect(calls[0].body.messages[0].content).toContain('<part n="4" from="1:00:00">');
  });
  it('gives no names when Claude did not give one per part', async () => {
    expect((await run(req({ do: 'names', title: 'C', parts }), [{ json: message('{"names": ["Only one"]}') }])).j).toEqual({ names: null });
  });
  it('needs at least two parts', async () => {
    expect(await run(req({ do: 'names', title: 'C', parts: parts.slice(0, 1) }))).toEqual({ status: 400, j: { error: 'There are no parts to name' } });
  });
});

describe('odd requests', () => {
  it('are turned away before Claude is asked', async () => {
    const calls: Call[] = [];
    expect((await run(req('{not json'), [], calls)).status).toBe(400);
    expect(await run(req({ do: 'poem' }), [], calls)).toEqual({ status: 400, j: { error: 'Ask for a quiz or for names' } });
    expect((await run(req({ ...QUIZ, transcript: 'x'.repeat(400_000) }), [], calls)).status).toBe(413);
    expect((await run(req(undefined, 'good', 'DELETE'), [], calls)).status).toBe(405);
    expect(calls).toHaveLength(0);
  });
});
