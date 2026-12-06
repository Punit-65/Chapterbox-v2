// 📖 Self study, checked against what the Streamlit app (chapterbox/model.py, ui/state.py) does with the same input.
import { describe, expect, it } from 'vitest';
import { emptyStore, parts, setDone, studied, watched, type Store } from '@/lib/model';
import {
  creditSelf, deleteLog, finishRun, logSelf, newMaterial, parseTopics, roundHalfEven, running, selfLog, startSelf, updateMaterial,
} from '@/lib/selfstudy';

// made by running chapterbox.model.parse_topics on each text (Python), so both apps read a topic list the same way
const CASES: { text: string; d: number; pp: number | null; want: { title: string; min: number; pages: string }[] }[] = [{"text": "Ch 1 · Units and measurement — 45m\nCh 2 · Motion in a straight line (1h 30m)\nCh 3 · Motion in a plane p. 52-80\nExercise 3.1 questions, 1:15", "d": 45, "pp": 4.0, "want": [{"title": "Ch 1 · Units and measurement", "min": 45, "pages": ""}, {"title": "Ch 2 · Motion in a straight line", "min": 90, "pages": ""}, {"title": "Ch 3 · Motion in a plane", "min": 116, "pages": "p. 52–80"}, {"title": "Exercise 3.1 questions", "min": 75, "pages": ""}]}, {"text": "- Vectors 1.5 h\n* Kinematics 2 hours\n• Laws of motion - 90\nChapter 3\nWork and energy pp. 120 to 150\n\n   \n---\nThermo 1h30\nOptics: 22.5 min", "d": 30, "pp": null, "want": [{"title": "Vectors", "min": 90, "pages": ""}, {"title": "Kinematics", "min": 120, "pages": ""}, {"title": "Laws of motion", "min": 90, "pages": ""}, {"title": "Chapter 3", "min": 30, "pages": ""}, {"title": "Work and energy", "min": 30, "pages": "p. 120–150"}, {"title": "Thermo", "min": 90, "pages": ""}, {"title": "Optics: 22.", "min": 5, "pages": ""}]}, {"text": "Ch 4 p. 10-12", "d": 45, "pp": 2.5, "want": [{"title": "Ch 4", "min": 8, "pages": "p. 10–12"}]}, {"text": "Ch 4 p. 10-12", "d": 45, "pp": null, "want": [{"title": "Ch 4", "min": 45, "pages": "p. 10–12"}]}, {"text": "Rotational motion 10m 1h", "d": 45, "pp": null, "want": [{"title": "Rotational motion 10m", "min": 60, "pages": ""}]}, {"text": "गति के नियम - 50\n电磁学 30m", "d": 45, "pp": null, "want": [{"title": "गति के नियम", "min": 50, "pages": ""}, {"title": "电磁学", "min": 30, "pages": ""}]}, {"text": "Long one 900 min\nTiny 1m\nMixed (2h 15m) [ ]", "d": 45, "pp": null, "want": [{"title": "Long one", "min": 600, "pages": ""}, {"title": "Tiny", "min": 5, "pages": ""}, {"title": "Mixed", "min": 135, "pages": ""}]}, {"text": "Ch 9 pages 1-5 (1:05)\nEssay, 3\nCase study | 40", "d": 20, "pp": 3, "want": [{"title": "Ch 9", "min": 65, "pages": "p. 1–5"}, {"title": "Essay", "min": 5, "pages": ""}, {"title": "Case study", "min": 40, "pages": ""}]}];

describe('topic lists', () => {
  it.each(CASES.map((c, i) => [i, c] as const))('case %i reads like the Streamlit app', (_, c) => {
    expect(parseTopics(c.text, c.d, c.pp)).toEqual(c.want);
  });
  it('rounds halves like Python', () => {
    expect([0.5, 1.5, 2.5, 7.5, 22.5, 3.4, 3.6].map(roundHalfEven)).toEqual([0, 2, 2, 8, 22, 3, 4]);
  });
});

const T0 = 1_796_000_000; // a moment, in seconds
function withBook(): { s: Store; key: string; ids: string[] } {
  const s = emptyStore();
  const c = newMaterial(s, 'Physics', 'book', parseTopics('Units 45m\nMotion 1h 30m\nVectors - 60'), T0 * 1000);
  return { s, key: 'c:' + c.id, ids: s.videos.map((v) => v.id) };
}

describe('your own material', () => {
  it('becomes a subject with one part per topic, its time as the length', () => {
    const { s, ids } = withBook();
    expect(s.courses[0]).toMatchObject({ kind: 'self', type: 'book', title: 'Physics' });
    expect(s.courses[0].order).toEqual(s.videos.map((v) => v.ytId));
    expect(s.videos.map((v) => [v.kind, v.title, v.duration, v.ytId.startsWith('self-st')])).toEqual([
      ['self', 'Units', 2700, true], ['self', 'Motion', 5400, true], ['self', 'Vectors', 3600, true],
    ]);
    expect(parts(s, s.videos[1])).toEqual([{ start: 0, title: 'Full video', idx: 0, key: '0', end: 5400, len: 5400 }]);
    expect(new Set(ids).size).toBe(3);
  });
  it('editing keeps what you did, adds, reorders and removes topics', () => {
    const { s, ids } = withBook();
    s.videos[0].notes['0'] = 'my notes';
    const r = updateMaterial(s, s.courses[0], [
      { id: ids[2], title: 'Vectors!', min: 50, pages: 'p. 1–9' },
      { id: ids[0], title: 'Units', min: 45, done: true },
      { id: null, title: 'New one', min: 20 },
      { id: null, title: '   ', min: 20 },
    ], T0 * 1000);
    expect(r).toEqual({ added: 1, removed: 1 });
    expect(s.videos.map((v) => v.title).sort()).toEqual(['New one', 'Units', 'Vectors!']);
    const units = s.videos.find((v) => v.id === ids[0])!;
    expect(units.done).toEqual({ '0': true });
    expect(units.notes).toEqual({ '0': 'my notes' });
    expect(s.videos.find((v) => v.id === ids[2])).toMatchObject({ duration: 3000, pages: 'p. 1–9' });
    expect(s.courses[0].order[0]).toBe(s.videos.find((v) => v.id === ids[2])!.ytId);
  });
  it('ticking a topic by hand counts its time as self study for that subject', () => {
    const { s, key } = withBook();
    const v = s.videos[0];
    setDone(s, v, parts(s, v)[0], true, '2026-12-06');
    expect(s.stats['2026-12-06']).toMatchObject({ c: 1, x: 2700, ss: 2700, sk: { read: 2700 }, p: { [key]: 2700 } });
    expect(s.stats['2026-12-06'].s ?? 0).toBe(0);
  });
});

describe('the ⏱ timer', () => {
  it('counts free study as self study, with the kind and subject', () => {
    const { s, key } = withBook();
    startSelf(s, key, 'questions', '2026-12-06', { now: T0 });
    expect(running(s)).toMatchObject({ s: key, kind: 'questions', self: true, free: true, units: [], day: '2026-12-06' });
    const rec = finishRun(s, '2026-12-06', { now: T0 + 1500, note: '  Q1-12  ' })!;
    expect(running(s)).toBeNull();
    expect(rec).toMatchObject({ elapsed: 1500, video: 0, self: true, kind: 'questions', note: 'Q1-12', s: key, start: T0, end: T0 + 1500 });
    expect(s.stats['2026-12-06']).toMatchObject({ x: 1500, ss: 1500, sk: { questions: 1500 }, p: { [key]: 1500 }, c: 0 });
    expect(s.py!.sessions).toHaveLength(1);
  });
  it('a forgotten timer can be fixed with the real minutes, and counts at least a minute', () => {
    const s = emptyStore();
    startSelf(s, null, 'read', '2026-12-06', { now: T0 });
    const rec = finishRun(s, '2026-12-06', { now: T0 + 5 * 3600, minutes: 40 })!;
    expect(rec).toMatchObject({ elapsed: 2400, end: T0 + 2400, s: null });
    startSelf(s, null, 'read', '2026-12-06', { now: T0 });
    expect(finishRun(s, '2026-12-06', { now: T0 + 10 })!.elapsed).toBe(60);
    expect(studied(s.stats['2026-12-06'])).toBe(2460);
  });
  it('on a topic: finished ticks it; not finished moves it on by the time studied', () => {
    const { s, ids } = withBook();
    startSelf(s, null, 'read', '2026-12-06', { now: T0, vid: ids[1] });
    expect(running(s)!.units).toEqual([{ vid: ids[1], key: '0', from: 0, to: 5400, vlen: 5400, cut: false, est: false }]);
    let rec = finishRun(s, '2026-12-06', { now: T0 + 1800, partial: true, rating: 3 })!;
    const motion = s.videos.find((v) => v.id === ids[1])!;
    expect(motion.done).toEqual({});
    expect(motion.reach).toEqual({ '0': 1800 });
    expect(motion.rate).toEqual({ '0': 3 });
    expect(rec.video).toBe(0);
    startSelf(s, null, 'read', '2026-12-06', { now: T0 + 2000, vid: ids[1] });
    expect(running(s)!.units[0].from).toBe(1800);
    rec = finishRun(s, '2026-12-06', { now: T0 + 5000 })!;
    expect(motion.done).toEqual({ '0': true });
    expect(rec.video).toBe(3600);
    expect(s.stats['2026-12-06'].c).toBe(1);
    expect(s.stats['2026-12-06'].ss).toBe(1800 + 3000);
  });
  it('while it runs, watching and ticking a lecture add no time of their own (no double counting)', () => {
    const s = emptyStore();
    s.videos.push({ id: 'v1', ytId: 'aaaaaaaaaaa', title: 'L', duration: 600, chapters: [], done: {}, notes: {} });
    startSelf(s, null, 'other', '2026-12-06', { now: T0 });
    const v = s.videos[0], p = parts(s, v)[0];
    watched(s, v, p, 300, '2026-12-06');
    setDone(s, v, p, true, '2026-12-06');
    expect(s.stats['2026-12-06']).toEqual({ s: 0, c: 1 });
  });
  it('cancelled or finished, the next one starts clean', () => {
    const s = emptyStore();
    startSelf(s, null, 'read', '2026-12-06', { now: T0 });
    expect(finishRun(s, '2026-12-06', { now: T0 + 100 })).not.toBeNull();
    expect(finishRun(s, '2026-12-06', { now: T0 + 200 })).toBeNull();
  });
});

describe('the log', () => {
  it('adds time you studied earlier, and takes it back again', () => {
    const s = emptyStore();
    const rec = logSelf(s, '2026-12-04', 30, 'c:x', 'notes', 'summary');
    expect(rec).toMatchObject({ day: '2026-12-04', elapsed: 1800, manual: true, start: null, kind: 'notes', note: 'summary' });
    expect(s.stats['2026-12-04']).toMatchObject({ x: 1800, ss: 1800, sk: { notes: 1800 }, p: { 'c:x': 1800 } });
    logSelf(s, '2026-12-05', 15, null, 'weird-kind');
    expect(selfLog(s, '2026-12-01').map((x) => x.day)).toEqual(['2026-12-05', '2026-12-04']);
    expect(selfLog(s, '2026-12-01')[0].kind).toBe('other');
    expect(deleteLog(s, rec.id)).toBe(true);
    expect(s.stats['2026-12-04']).toMatchObject({ x: 0, ss: 0, sk: { notes: 0 }, p: { 'c:x': 0 } });
    expect(deleteLog(s, 'nope')).toBe(false);
  });
  it('never takes a day below zero', () => {
    const s = emptyStore();
    creditSelf(s, '2026-12-01', 100, null, 'read');
    creditSelf(s, '2026-12-01', -500, null, 'read');
    expect(s.stats['2026-12-01']).toMatchObject({ x: 0, ss: 0 });
  });
});
