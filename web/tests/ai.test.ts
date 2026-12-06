// 🧠 Quizzes and 🏷 topic names: the parts the browser and the Cloudflare function share (port of tests/test_ai.py),
// and the browser's side, with the site's /api/ai faked.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asCard, cleanTranscript, cut, isAutoSplit, namesPrompt, partTexts, quizPrompt, readNames, readQuiz, transcriptBetween } from '@/lib/ai';
import { applyNames, askQuiz, keepTranscripts, nameParts, namedNote, transcriptOf } from '@/lib/aiclient';
import { emptyStore, type Video } from '@/lib/model';
import { autoSplit, decodeGrab, importLectures } from '@/lib/youtube';

// lecture 2 (80 min): a new topic every 20 minutes
const TX: [number, string][] = Array.from({ length: 160 }, (_, i) => [i * 30, `words about topic ${Math.floor((i * 30) / 1200)} at ${i * 30}`]);
const lecture = (over: Partial<Video> = {}): Video => ({
  id: 'v2', ytId: 'calcLect002', title: 'Continuity', duration: 4800, chapters: autoSplit(4800, 20), done: { '1200': true }, notes: {},
  lastChapter: 0, lastTime: 0, ...over,
} as Video);

describe('what is said in a lecture', () => {
  it('keeps only usable lines, in order, tidied', () => {
    expect(cleanTranscript([[30, '  two\n words '], [0, 'one'], [5.7, 'x'], [-3, 'early'], ['1', 'no'], [9], [12, '   '], 'junk', [Infinity, 'no']]))
      .toEqual([[0, 'one'], [0, 'early'], [5, 'x'], [30, 'two words']]);
    expect(cleanTranscript(null)).toEqual([]);
    expect(cleanTranscript([[0, 'y'.repeat(2500)]])[0][1]).toHaveLength(2000);
  });
  it('gives the words between two times', () => {
    const tx = cleanTranscript(TX);
    expect(transcriptBetween(tx, 1200, 1260)).toBe('words about topic 1 at 1200 words about topic 1 at 1230');
    expect(transcriptBetween(tx, 4740, null)).toBe('words about topic 3 at 4740 words about topic 3 at 4770');
    expect(transcriptBetween(tx, 0, null, 10)).toBe('words abou');
  });
  it('never cuts an emoji in half', () => {
    expect(cut('ab😀c', 3)).toBe('ab');
    expect(cut('ab😀c', 4)).toBe('ab😀');
  });
});

describe('🏷 topic names', () => {
  it('only for lectures split into equal parts', () => {
    expect(isAutoSplit(lecture())).toBe(true);
    expect(isAutoSplit(lecture({ chapters: [{ start: 0, title: 'Intro' }, { start: 60, title: 'Part 2' }] }))).toBe(false);
    expect(isAutoSplit(lecture({ chapters: [{ start: 0, title: 'Part 1' }] }))).toBe(false);
    expect(isAutoSplit(lecture({ chapters: [] }))).toBe(false);
  });
  it('sends what is said in each part', () => {
    const texts = partTexts(lecture().chapters, cleanTranscript(TX), 4800)!;
    expect(texts).toHaveLength(4);
    expect(texts[1].startsWith('words about topic 1 at 1200')).toBe(true);
    expect(texts[1]).not.toContain('topic 2');
    const prompt = namesPrompt('Continuity', lecture().chapters.map((c, i) => ({ start: c.start, text: texts[i] })));
    expect(prompt).toContain('Lecture: Continuity\n\n<part n="1" from="0:00">\nwords about topic 0 at 0');
    expect(prompt).toContain('<part n="2" from="20:00">\nwords about topic 1 at 1200');
    expect(prompt.endsWith('Give exactly 4 names, one per part, in order.')).toBe(true);
    expect(namesPrompt('L', [{ start: 0, text: '' }, { start: 3700, text: 'x' }])).toContain('<part n="1" from="0:00">\n(nothing said)\n</part>\n\n<part n="2" from="1:01:40">');
  });
  it('asks nothing when too little is said', () => {
    expect(partTexts(lecture().chapters, [[0, 'hi']], 4800)).toBeNull();
  });
  it('tidies the names, and wants exactly one per part', () => {
    expect(readNames({ names: ['  "Limits  of\nsequences." ', "'Epsilon'", 'x'.repeat(100)] }, 3)).toEqual(['Limits of sequences', 'Epsilon', 'x'.repeat(80)]);
    expect(readNames({ names: ['A', 'B'] }, 3)).toBeNull();
    expect(readNames({ names: ['A', '...', 'C'] }, 3)).toBeNull();
    expect(readNames({}, 2)).toBeNull();
  });
});

describe('🧠 quiz', () => {
  it('puts the chapter, your notes and what is said in the request', () => {
    const p = quizPrompt({ course: 'Calculus', lecture: 'Lecture 1', chapter: 'Limit laws', others: ['Intro', 'Examples'], notes: ' sum rule! ', transcript: 'the sum rule says' });
    expect(p).toBe('Course: Calculus\n\nLecture: Lecture 1\n\nThis chapter: Limit laws\n\n'
      + 'Other chapters of the lecture (for context, do not ask about them): Intro; Examples\n\n'
      + '<transcript>\nthe sum rule says\n</transcript>\n\n<my_notes>\nsum rule!\n</my_notes>\n\nWrite 5 questions.');
    const bare = quizPrompt({ course: 'C', lecture: 'L', chapter: 'Part 2', others: [] });
    expect(bare).toBe('Course: C\n\nLecture: L\n\nThis chapter: Part 2\n\n'
      + 'There is no transcript: ask about what a chapter with this title in this lecture normally teaches.\n\nWrite 5 questions.');
  });
  it('keeps only usable questions', () => {
    const out = {
      questions: [
        ...Array.from({ length: 5 }, (_, i) => ({ q: `Question ${i}?`, choices: ['A', 'B', 'C', 'D'], answer: i % 4, why: `Because ${i}.` })),
        { q: 'Broken', choices: ['only one'], answer: 3, why: '' },
      ],
    };
    const qs = readQuiz({ questions: [out.questions[5], ...out.questions] });
    expect(qs).toHaveLength(5);
    expect(qs[1]).toEqual({ q: 'Question 1?', choices: ['A', 'B', 'C', 'D'], answer: 1, why: 'Because 1.' });
    expect(readQuiz({ questions: [{ q: ' Q ', choices: [' a ', '', 'b'], answer: 1, why: null }] })).toEqual([{ q: 'Q', choices: ['a', 'b'], answer: 1, why: '' }]);
    expect(readQuiz({ questions: [{ q: 'Q', choices: ['a', 'b'], answer: 2 }, { q: 'Q', choices: ['a', 'b'], answer: 0.5 }, { q: '', choices: ['a', 'b'], answer: 0 }] })).toEqual([]);
    expect(readQuiz(null)).toEqual([]);
  });
  it('makes flashcards: the question, then the right answer and why', () => {
    expect(asCard({ q: 'Question 2?', choices: ['A', 'B', 'C', 'D'], answer: 2, why: 'Because 2.' })).toEqual({ q: 'Question 2?', a: 'C\n\nBecause 2.' });
    expect(asCard({ q: 'Q', choices: ['A', 'B'], answer: 0, why: '' })).toEqual({ q: 'Q', a: 'A' });
  });
});

describe('the 📥 bookmark brings subtitles', () => {
  const data = {
    v: [
      { y: 'calcLect001', t: 'L1', d: 5400, c: [[0, 'Intro']], tx: [[0, 'x']] },
      { y: 'calcLect002', t: 'L2', d: 4800, c: [], tx: TX },
      { y: 'calcLect003', t: 'L3', d: 6000, c: [], dl: '0:00 Welcome\n15:00 Slopes\n45:00 Power rule', tx: TX },
    ],
  };
  it('only for lectures without chapters, and they are never saved', async () => {
    const got = await decodeGrab(JSON.stringify(data));
    expect(Object.keys(got.tx!)).toEqual(['calcLect002']); // lecture 3's description had chapters, so its subtitles aren't needed
    expect(got.v.every((v) => !('tx' in v))).toBe(true);
    const s = emptyStore();
    importLectures(s, got, 20, 1000);
    expect(JSON.stringify(s)).not.toContain('words about');
  });
});

describe('in the browser', () => {
  const calls: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const fake = (answer: (body: any) => [number, unknown]) => // eslint-disable-line @typescript-eslint/no-explicit-any
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push(body);
      const [status, j] = answer(body);
      return new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json' } });
    }));
  afterEach(() => {
    vi.unstubAllGlobals();
    calls.length = 0;
  });

  it('remembers subtitles for the visit only', () => {
    expect(keepTranscripts({ calcLect002: TX, empty: [], junk: 'x' })).toEqual(['calcLect002']);
    expect(transcriptOf('calcLect002')?.[1]).toEqual([30, 'words about topic 0 at 30']);
    expect(transcriptOf('empty')).toBeUndefined();
  });

  it('names split parts by topic: only names change', async () => {
    keepTranscripts({ calcLect002: TX, calcLect001: TX });
    fake((b) => [200, { names: b.parts.map((_: unknown, i: number) => `Topic ${i}`) }]);
    const s = emptyStore();
    const v = lecture();
    const other = lecture({ id: 'v1', ytId: 'calcLect001', title: 'Limits', chapters: [{ start: 0, title: 'Intro' }, { start: 60, title: 'Part 2' }] });
    s.videos.push(v, other);
    const { named, problems } = await nameParts([v, other]);
    expect(problems).toEqual([]);
    expect(calls).toHaveLength(1); // real chapters are never renamed
    expect(calls[0].do).toBe('names');
    expect(calls[0].title).toBe('Continuity');
    expect(calls[0].parts.map((p: { start: number }) => p.start)).toEqual([0, 1200, 2400, 3600]);
    expect(calls[0].parts[1].text.startsWith('words about topic 1 at 1200')).toBe(true);
    expect(applyNames(s, named)).toBe(1);
    expect(v.chapters.map((c) => c.title)).toEqual(['Topic 0', 'Topic 1', 'Topic 2', 'Topic 3']);
    expect(v.chapters.map((c) => c.start)).toEqual([0, 1200, 2400, 3600]);
    expect(v.done).toEqual({ '1200': true });
    expect(other.chapters[0].title).toBe('Intro');
    expect(namedNote(1, [])).toBe(' 🏷 Named the parts of 1 lecture by topic.');
    expect(namedNote(2, ['Claude is busy'])).toBe(' 🏷 Named the parts of 2 lectures by topic. (🏷 Topic names: Claude is busy.)');
  });

  it('leaves a lecture alone when its parts changed in the meantime', async () => {
    keepTranscripts({ calcLect002: TX });
    fake((b) => [200, { names: b.parts.map((_: unknown, i: number) => `Topic ${i}`) }]);
    const s = emptyStore();
    const v = lecture();
    s.videos.push(v);
    const { named } = await nameParts([v]);
    v.chapters = autoSplit(4800, 10);
    expect(applyNames(s, named)).toBe(0);
    expect(v.chapters[1].title).toBe('Part 2');
  });

  it('says what went wrong, and keeps the parts as they were', async () => {
    keepTranscripts({ calcLect002: TX });
    fake(() => [502, { error: 'The Anthropic API key in the Cloudflare settings was refused' }]);
    const { named, problems } = await nameParts([lecture()]);
    expect(named).toEqual({});
    expect(problems).toEqual(['The Anthropic API key in the Cloudflare settings was refused']);
  });

  it('asks for a quiz', async () => {
    fake(() => [200, { questions: [{ q: 'Q?', choices: ['A', 'B'], answer: 1, why: 'W' }] }]);
    const a = { course: 'C', lecture: 'L', chapter: 'Ch', others: ['O'], notes: 'n', transcript: 't' };
    expect(await askQuiz(a)).toEqual([{ q: 'Q?', choices: ['A', 'B'], answer: 1, why: 'W' }]);
    expect(calls[0]).toEqual({ do: 'quiz', ...a });
    fake(() => [403, { error: 'not-allowed', email: 'x@y.z' }]);
    await expect(askQuiz(a)).rejects.toThrow("Claude isn't turned on for your account on this site");
    fake(() => [200, { questions: [] }]);
    await expect(askQuiz(a)).rejects.toThrow('Claude gave no usable questions. Try again');
  });
});
