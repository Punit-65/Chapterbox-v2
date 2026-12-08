// 🚀 Starter courses: popular free YouTube playlists for JEE and NEET, so someone new can add their subjects with one
// tap and start studying right away, instead of looking at an empty page. Each playlist's lectures and chapters were
// read from YouTube once and are kept in Supabase (table `starters`, supabase/starters.sql): adding one is instant and
// doesn't depend on YouTube answering the site. Only when that copy can't be read does it fall back to reading YouTube.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Store } from './model';
import { importLectures, playlistId, type ImportResult, type Share } from './youtube';

/** One YouTube playlist, as it was when its copy was made (December 2026). */
export type StarterList = { id: string; name: string; lectures: number; hours: number };
/** A teacher's (or channel's) series for a subject: one playlist, or a few that go together (chemistry's three parts). */
export type StarterOption = { id: string; series: string; channel: string; lang: 'Hinglish' | 'English'; lists: StarterList[] };
export type StarterSubject = { subject: string; options: StarterOption[] };
export type Exam = { id: 'jee' | 'neet'; name: string; about: string; subjects: StarterSubject[] };

/** Parts of a lecture with no chapters of its own: long one-shots are cut into parts of this many minutes. */
export const PART_MIN = 30;

const pw = (subject: string, lists: StarterList[]): StarterOption => ({
  id: `pw-${subject}`, series: 'Manzil 2026', channel: 'Physics Wallah (JEE Wallah)', lang: 'Hinglish', lists,
});
const vedantu = (subject: string, teacher: string, list: StarterList): StarterOption => ({
  id: `vedantu-${subject}`, series: `One Shot Marathon, ${teacher}`, channel: 'Vedantu JEE English', lang: 'English', lists: [list],
});
const allen = (subject: string, list: StarterList): StarterOption => ({
  id: `allen-${subject}`, series: 'Aagaz 2026', channel: 'ALLEN NEET', lang: 'Hinglish', lists: [list],
});

export const EXAMS: Exam[] = [
  {
    id: 'jee', name: 'JEE', about: 'JEE Main and Advanced',
    subjects: [
      {
        subject: 'Physics',
        options: [
          pw('physics', [{ id: 'PLxyGaR3hEy3gYPGsrnKx-XAi3yV6rocEx', name: 'Physics · PW Manzil 2026', lectures: 26, hours: 178.5 }]),
          vedantu('physics', 'Shreyas Sir', { id: 'PL24P3-cdGKKvCOYFHE9RIZekSwgM-f-vc', name: 'Physics · Vedantu One Shot Marathon', lectures: 38, hours: 121 }),
        ],
      },
      {
        subject: 'Chemistry',
        options: [
          pw('chemistry', [
            { id: 'PLxyGaR3hEy3hVmPjmool3j3U78cTYxYq-', name: 'Physical Chemistry · PW Manzil 2026', lectures: 9, hours: 61 },
            { id: 'PLxyGaR3hEy3jWivnsFTb5uvzpHZK3qvDj', name: 'Organic Chemistry · PW Manzil 2026', lectures: 9, hours: 50.1 },
            { id: 'PLxyGaR3hEy3hUTwPWVhqBOR0l_1o3vyCs', name: 'Inorganic Chemistry · PW Manzil 2026', lectures: 6, hours: 42.6 },
          ]),
          vedantu('chemistry', "Diksha Ma'am", { id: 'PL24P3-cdGKKt3fG5RjPt2vo2t_wZuWOMY', name: 'Chemistry · Vedantu One Shot Marathon', lectures: 28, hours: 135.7 }),
        ],
      },
      {
        subject: 'Maths',
        options: [
          pw('maths', [{ id: 'PLxyGaR3hEy3hJnlzYRfM6-sFuIEj0WRoC', name: 'Maths · PW Manzil 2026', lectures: 29, hours: 147.8 }]),
          vedantu('maths', "Namrata Ma'am", { id: 'PL24P3-cdGKKvrYOhzi7Qqq-I_J1Nmvl8Y', name: 'Maths · Vedantu One Shot Marathon', lectures: 37, hours: 127.7 }),
        ],
      },
    ],
  },
  {
    id: 'neet', name: 'NEET', about: 'NEET UG',
    subjects: [
      {
        subject: 'Physics',
        options: [
          allen('physics', { id: 'PLru9htpOg_gdu2KTm-9x3I0POx4gcR8GF', name: 'Physics · ALLEN Aagaz 2026', lectures: 29, hours: 192.8 }),
          {
            id: 'pwneet-physics', series: 'UMMEED 2026, class 11 and 12', channel: 'Physics Wallah (PW NEET)', lang: 'Hinglish',
            lists: [
              { id: 'PL3m-p7hatfDqRz1v-aN5pNZtHZe4wrjX_', name: 'Physics 11 · PW UMMEED 2026', lectures: 14, hours: 106.2 },
              { id: 'PL3m-p7hatfDpN6bnsKVzL3pltkD8WlLqL', name: 'Physics 12 · PW UMMEED 2026', lectures: 13, hours: 68.8 },
            ],
          },
        ],
      },
      {
        subject: 'Chemistry',
        options: [
          allen('chemistry', { id: 'PLru9htpOg_gfntexp5UewLaoKphx6H8ix', name: 'Chemistry · ALLEN Aagaz 2026', lectures: 25, hours: 117.7 }),
          {
            id: 'pwneet-chemistry', series: 'UMMEED 2026, physical and organic', channel: 'Physics Wallah (PW NEET)', lang: 'Hinglish',
            lists: [
              { id: 'PL3m-p7hatfDobHbub2i_KqtJhnbUQj-1_', name: 'Physical Chemistry · PW UMMEED 2026', lectures: 8, hours: 39.1 },
              { id: 'PL3m-p7hatfDplgfnfZ529n_9Q0BCaqZbO', name: 'Organic Chemistry · PW UMMEED 2026', lectures: 11, hours: 41.4 },
            ],
          },
        ],
      },
      {
        subject: 'Biology',
        options: [
          allen('biology', { id: 'PLru9htpOg_gdafDcr6je8zPI62LosWk_Y', name: 'Biology · ALLEN Aagaz 2026', lectures: 29, hours: 119.2 }),
          {
            id: 'unacademy-biology', series: 'NCERT 360°, Seep Pahuja', channel: 'Unacademy NEET', lang: 'Hinglish',
            lists: [{ id: 'PLsgHooHkqhhOpw_jgw7uGzmrWiGT2axH3', name: 'Biology · Unacademy NCERT 360°', lectures: 48, hours: 91.8 }],
          },
        ],
      },
    ],
  },
];

export const examOf = (id: string | null | undefined): Exam | null => EXAMS.find((e) => e.id === id) ?? null;
export const allOptions = (): StarterOption[] => EXAMS.flatMap((e) => e.subjects.flatMap((s) => s.options));
export const optionById = (id: string): StarterOption | null => allOptions().find((o) => o.id === id) ?? null;
/** The starter playlist a YouTube link points to (so pasting a starter's link uses the copy too). */
export function starterFor(link: string): StarterList | null {
  const pl = playlistId(link);
  if (!pl) return null;
  for (const o of allOptions()) for (const l of o.lists) if (l.id === pl) return l;
  return null;
}

/** Is this playlist already one of your courses? */
export const hasList = (s: Store, id: string) => s.courses.some((c) => c.id === id && s.videos.some((v) => v.course === id));
export const hasOption = (s: Store, o: StarterOption) => o.lists.every((l) => hasList(s, l.id));

/** The kept copy of a starter playlist, in the format importLectures() takes. null when it can't be read (no Supabase,
 *  no connection, or the table isn't there yet). */
export async function readStarter(sb: SupabaseClient | null, id: string): Promise<Share | null> {
  if (!sb) return null;
  try {
    const { data, error } = await sb.from('starters').select('data').eq('id', id).maybeSingle();
    if (error || !data?.data) return null;
    return checkShare(data.data, id);
  } catch {
    return null;
  }
}

/** Only well-formed playlists of this id go in (the copy comes from the network). */
export function checkShare(x: unknown, id: string): Share | null {
  const d = x as Share;
  if (!d || typeof d !== 'object' || !Array.isArray(d.v) || d.p?.id !== id) return null;
  const v = d.v.filter((it) => it && typeof it.y === 'string' && /^[\w-]{11}$/.test(it.y));
  return v.length ? { p: { id, t: String(d.p.t || '') }, v } : null;
}

/** Add a starter playlist to your courses, under its short name (e.g. "Physics · PW Manzil 2026"). Lectures with no
 *  chapters are cut into PART_MIN-minute parts, so there is still something to tick off. Adding it again only updates. */
export function addStarter(s: Store, list: StarterList, data: Share, examId: string | null, nowMs = Date.now()): ImportResult {
  const r = importLectures(s, { p: { id: list.id, t: list.name }, v: data.v }, PART_MIN, nowMs);
  if (r.course) {
    r.course.title = list.name; // the short name, also when it was added before under YouTube's long title
    if (examId) r.course.starter = examId;
  }
  return r;
}
