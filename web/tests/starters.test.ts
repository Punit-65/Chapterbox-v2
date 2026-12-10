// 🚀 The starter courses: the catalog is well formed, and adding one makes a course you can study right away.
import { describe, expect, it } from 'vitest';
import { courseVideos, emptyStore, ensure, parts } from '@/lib/model';
import {
  addStarter, allOptions, checkShare, EXAMS, examOf, facts, hasList, hasOption, hrs, linkOf, oneVideo, optionById, PART_MIN,
  readStarter, starterFor, type StarterList,
} from '@/lib/starters';
import type { Share } from '@/lib/youtube';

const LIST: StarterList = { id: 'PLxyGaR3hEy3gYPGsrnKx-XAi3yV6rocEx', name: 'Physics · PW Manzil 2026', lectures: 26, hours: 178.5 };
const share = (): Share => ({
  p: { id: LIST.id, t: 'Manzil 2026: Complete PHYSICS in One Shot for JEE Main + Advanced' },
  v: [
    { y: 'wE0xrUuJLnk', t: 'GRAVITATION in One Shot', d: 14007, c: [[0, 'Introduction'], [310, 'Basics of Gravitation'], [1200, 'Field']] },
    { y: 'XJZ1PdXyJU4', t: 'ERROR & MEASUREMENT in One Shot', d: 7200, c: [] },
  ],
});

const C = optionById('apna-c')!.lists[0]; // a programming course that is one long video with chapters

describe('the catalog', () => {
  it('has JEE, NEET, programming and ECE, each subject with a suggested series first', () => {
    expect(EXAMS.map((e) => e.id)).toEqual(['jee', 'neet', 'code', 'ece']);
    expect(examOf('jee')!.subjects.map((s) => s.subject)).toEqual(['Physics', 'Chemistry', 'Maths']);
    expect(examOf('neet')!.subjects.map((s) => s.subject)).toEqual(['Physics', 'Chemistry', 'Biology']);
    expect(examOf('code')!.subjects.map((s) => s.subject)).toEqual(['C', 'Python', 'C++', 'Java', 'HTML', 'CSS', 'JavaScript']);
    expect(examOf('ece')!.subjects.map((s) => s.subject)).toEqual([
      'Network Theory', 'Electronic Devices', 'Analog Electronics', 'Digital Electronics', 'Signals and Systems', 'Control Systems',
      'Communication', 'Electromagnetics', 'Microprocessors', 'DSP',
    ]);
    expect(EXAMS.map((e) => [e.pick, e.unit])).toEqual([['each', 'subject'], ['each', 'subject'], ['some', 'language'], ['some', 'subject']]);
    expect(examOf('other')).toBeNull();
    for (const e of EXAMS) for (const s of e.subjects) expect(s.options.length).toBeGreaterThan(0);
  });
  it('the first-day page has its own words for programming and ECE (JEE and NEET get "Your JEE lectures")', () => {
    expect(EXAMS.map((e) => e.heading)).toEqual([undefined, undefined, 'Learn to code', 'Your ECE subjects']);
    for (const e of EXAMS) expect(!!e.lead).toBe(!!e.heading);
    expect(examOf('ece')!.lead).toMatch(/^Tap the subjects you’re studying/);
    // ECE's button names its subjects in a few words; the others list every subject
    expect(EXAMS.map((e) => !!e.topics)).toEqual([false, false, false, true]);
    expect(examOf('ece')!.topics!.length).toBeLessThan(90);
  });
  it('ECE: every subject has whole courses, one in English at least, and most a Hindi or Hinglish one too', () => {
    const ece = examOf('ece')!;
    for (const s of ece.subjects) {
      expect(s.options.length, s.subject).toBeGreaterThanOrEqual(2);
      expect(s.options.length, s.subject).toBeLessThanOrEqual(4);
      expect(s.options.some((o) => o.lang === 'English'), s.subject).toBe(true);
      for (const o of s.options)
        for (const l of o.lists) {
          expect(oneVideo(l), o.id).toBe(false); // playlists, one lecture each
          expect(l.lectures, o.id).toBeGreaterThan(5); // a course, not a video or two
          expect(l.name.endsWith(` · ${o.channel.replace(/ \(.*\)$/, '')}`), l.name).toBe(true); // "… · GATE Wallah"
        }
    }
    expect(ece.subjects.filter((s) => s.options.some((o) => o.lang !== 'English')).length).toBe(9); // all but DSP
    expect(facts(optionById('funda-comm')!)).toBe('English · 216 lectures · 44 h · 2 playlists');
    expect(facts(optionById('gw-network')!)).toBe('Hinglish · 9 lectures · 12 h');
    expect(facts(optionById('neso-digital')!)).toBe('English · 202 lectures · 30 h');
  });
  it('every language has courses in Hindi and in English, Hindi first', () => {
    for (const s of examOf('code')!.subjects) {
      expect(s.options.map((o) => o.lang).join(' ')).toMatch(/^Hindi( Hindi)* English( English)*$/);
      expect(s.options.length).toBeLessThanOrEqual(4);
      const first = s.options[0].lists[0];
      expect(oneVideo(first) ? first.chapters : first.lectures).toBeGreaterThan(1); // the suggested one has chapters
    }
  });
  it('every starter is a real-looking YouTube playlist or video, listed once, with a short name', () => {
    const ids = allOptions().flatMap((o) => o.lists.map((l) => l.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(allOptions().map((o) => o.id)).size).toBe(allOptions().length);
    for (const e of EXAMS)
      for (const s of e.subjects)
        for (const o of s.options) {
          expect(optionById(o.id)).toBe(o);
          for (const l of o.lists) {
            if (oneVideo(l)) {
              expect(l.lectures).toBe(1);
              expect(l.chapters === 0 || l.chapters! > 1).toBe(true); // 0: no chapters, cut into parts
              expect(linkOf(l)).toBe(`https://www.youtube.com/watch?v=${l.id}`);
            } else {
              expect(l.id).toMatch(/^PL[\w-]{16,40}$/);
              expect(linkOf(l)).toBe(`https://www.youtube.com/playlist?list=${l.id}`);
            }
            // its name in Courses: "Python · Apna College"; an ECE course says what part of the subject it teaches when
            // that's narrower ("Op-Amps · All About Electronics" under Analog Electronics)
            if (o.lists.length === 1 && e.id !== 'ece') expect(l.name.startsWith(`${s.subject} · `)).toBe(true);
            expect(l.name).toMatch(/^[A-Z0-9][\w +#-]* · \S/);
            expect(l.lectures).toBeGreaterThan(0);
            expect(l.hours).toBeGreaterThan(0);
          }
        }
  });
  it('says what each one is in a line', () => {
    expect(facts(optionById('pw-physics')!)).toBe('Hinglish · 26 lectures · 179 h');
    expect(facts(optionById('pw-chemistry')!)).toBe('Hinglish · 24 lectures · 154 h · 3 playlists');
    expect(facts({ id: 'x', series: '', channel: '', lang: 'English', lists: [{ id: 'rfscVS0vtbw', name: 'Python · x', lectures: 1, hours: 4.45, chapters: 18 }] }))
      .toBe('English · one video, 18 chapters · 4.5 h');
    expect(facts(optionById('apna-html')!)).toBe('Hindi · one video in 30-minute parts · 2 h');
    expect(facts(optionById('harry-java')!)).toBe('Hindi · 113 lectures · 29 h');
    expect([hrs(0.4), hrs(1.2), hrs(6.9), hrs(10.53), hrs(178.5)]).toEqual(['24 min', '1 h', '7 h', '11 h', '179 h']);
  });
  it('knows a starter by its YouTube link', () => {
    expect(starterFor(`https://www.youtube.com/playlist?list=${LIST.id}`)?.name).toBe(LIST.name);
    expect(starterFor(`https://www.youtube.com/watch?v=wE0xrUuJLnk&list=${LIST.id}&index=2`)?.id).toBe(LIST.id);
    expect(starterFor('https://www.youtube.com/playlist?list=PLsomethingElse12345')).toBeNull();
    expect(starterFor('https://youtu.be/wE0xrUuJLnk')).toBeNull();
    // a course that is one video: by its own link (not when the link is to another playlist)
    expect(starterFor(`https://youtu.be/${C.id}?t=120`)).toBe(C);
    expect(starterFor(`https://www.youtube.com/watch?v=${C.id}`)).toBe(C);
    expect(starterFor(`https://www.youtube.com/watch?v=${C.id}&list=RD${C.id}&start_radio=1`)).toBe(C);
    expect(starterFor(`https://www.youtube.com/watch?v=${C.id}&list=PLsomethingElse12345`)).toBeNull();
  });
});

describe('adding one', () => {
  it('makes a course under its short name, with chapters, and cuts lectures without chapters into parts', () => {
    const s = emptyStore();
    const r = addStarter(s, LIST, share(), 'jee', 1_000);
    expect(r.course).toMatchObject({ id: LIST.id, title: LIST.name, starter: 'jee' });
    const vids = courseVideos(s, r.course!);
    expect(vids.map((v) => v.ytId)).toEqual(['wE0xrUuJLnk', 'XJZ1PdXyJU4']);
    expect(vids[0].chapters.map((c) => c.title)).toEqual(['Introduction', 'Basics of Gravitation', 'Field']);
    expect(vids[1].chapters.map((c) => c.start)).toEqual([0, 1800, 3600, 5400]); // 2 h in 30-minute parts
    expect(PART_MIN).toBe(30);
    const o = optionById('pw-physics')!;
    expect(hasOption(s, o)).toBe(true);
    expect(hasOption(s, optionById('pw-maths')!)).toBe(false);
  });
  it('a course that is one long video becomes a course with that lecture and its chapters', () => {
    const s = emptyStore();
    const copy: Share = { p: { id: C.id, t: 'C Language Tutorial for Beginners (with Notes & Practice Questions)' }, v: [
      { y: C.id, t: 'C Language Tutorial for Beginners (with Notes & Practice Questions)', d: 37927, c: [[0, 'Introduction'], [618, 'Variables'], [2400, 'Instructions']] },
    ] };
    const r = addStarter(s, C, copy, 'code', 1_000);
    expect(r.course).toMatchObject({ id: C.id, title: C.name, starter: 'code' });
    const vids = courseVideos(s, r.course!);
    expect(vids.length).toBe(1);
    expect(parts(s, vids[0]).map((p) => p.title)).toEqual(['Introduction', 'Variables', 'Instructions']);
    expect(hasList(s, C.id)).toBe(true);
    expect(hasOption(s, optionById('apna-c')!)).toBe(true);
    expect(hasOption(s, optionById('harry-c')!)).toBe(false);
  });
  it('adding it again keeps what you did', () => {
    const s = ensure(emptyStore());
    addStarter(s, LIST, share(), 'jee', 1_000);
    const v = s.videos[0];
    v.done['310'] = true;
    v.notes['310'] = 'Kepler';
    s.courses[0].title = 'Old long title';
    addStarter(s, LIST, share(), 'jee', 2_000);
    expect(s.videos.length).toBe(2);
    expect(s.courses.length).toBe(1);
    expect(s.videos[0].done['310']).toBe(true);
    expect(s.videos[0].notes['310']).toBe('Kepler');
    expect(s.courses[0].title).toBe(LIST.name);
  });
});

describe('the kept copy', () => {
  it('takes only a well-formed copy of the same playlist', () => {
    expect(checkShare(share(), LIST.id)?.v.length).toBe(2);
    expect(checkShare(share(), 'PLother')).toBeNull();
    expect(checkShare({ p: { id: LIST.id }, v: [{ y: 'bad id' }, null] }, LIST.id)).toBeNull();
    expect(checkShare('nope', LIST.id)).toBeNull();
    expect(checkShare({ p: { id: LIST.id, t: 'x' }, v: [{ y: 'wE0xrUuJLnk' }, { y: '<script>' }] }, LIST.id)?.v.map((x) => x.y)).toEqual(['wE0xrUuJLnk']);
  });
  it('reads it from Supabase, and gives null when it can’t', async () => {
    const asked: string[] = [];
    const fake = (row: unknown, error: unknown = null) => ({
      from: (t: string) => ({ select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => (asked.push(`${t}:${id}`), { data: row, error }) }) }) }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((await readStarter(fake({ data: share() }) as any, LIST.id))?.v.length).toBe(2);
    expect(asked).toEqual([`starters:${LIST.id}`]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await readStarter(fake(null, { message: 'missing' }) as any, LIST.id)).toBeNull();
    expect(await readStarter(null, LIST.id)).toBeNull();
  });
});
