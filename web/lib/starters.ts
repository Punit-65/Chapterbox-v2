// 🚀 Starter courses: popular free YouTube courses for JEE, NEET, programming (C, Python, C++, Java, HTML, CSS and
// JavaScript) and ECE (electronics and communication engineering: B.Tech subjects and GATE), so someone new can add
// their subjects with one tap and start studying right away, instead of looking at an empty page. Each course's
// lectures and chapters were read from YouTube once and are kept in Supabase (table `starters`, supabase/starters.sql):
// adding one is instant and doesn't depend on YouTube answering the site. Only when that copy can't be read does it
// fall back to reading YouTube.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Store } from './model';
import { importLectures, playlistId, ytId, type ImportResult, type Share } from './youtube';

/** One YouTube playlist, or one long video (then `id` is its 11-character video id and `chapters` says how many
 *  chapters it has, 0 when it has none and is cut into parts), as it was when its copy was made (December 2026). */
export type StarterList = { id: string; name: string; lectures: number; hours: number; chapters?: number };
/** A teacher's (or channel's) series for a subject: one playlist, or a few that go together (chemistry's three parts). */
export type StarterOption = { id: string; series: string; channel: string; lang: 'Hinglish' | 'Hindi' | 'English'; lists: StarterList[] };
export type StarterSubject = { subject: string; options: StarterOption[] };
/** What you study for. An exam needs every subject, so each starts with its suggested series picked (`pick: 'each'`);
 *  for programming you pick the languages you want, and for ECE the subjects you're studying (`pick: 'some'`). The id
 *  is kept in settings.exam and on the courses it adds (course.starter). `cta`: Home's button. `topics`: what its
 *  button lists, when naming every subject would be too long. `heading` and `lead`: the first-day page's words above
 *  the picker (an exam without them gets "Your JEE lectures"). */
export type Exam = {
  id: 'jee' | 'neet' | 'code' | 'ece'; name: string; about: string; cta: string; pick: 'each' | 'some'; unit: 'subject' | 'language';
  topics?: string; heading?: string; lead?: string;
  subjects: StarterSubject[];
};

/** Parts of a lecture with no chapters of its own: long one-shots are cut into parts of this many minutes. */
export const PART_MIN = 30;

/** A starter that is one long video with chapters, not a playlist. */
export const oneVideo = (l: { id: string }) => /^[\w-]{11}$/.test(l.id);
/** Its YouTube link. */
export const linkOf = (l: { id: string }) =>
  oneVideo(l) ? `https://www.youtube.com/watch?v=${l.id}` : `https://www.youtube.com/playlist?list=${l.id}`;

const pw = (subject: string, lists: StarterList[]): StarterOption => ({
  id: `pw-${subject}`, series: 'Manzil 2026', channel: 'Physics Wallah (JEE Wallah)', lang: 'Hinglish', lists,
});
const vedantu = (subject: string, teacher: string, list: StarterList): StarterOption => ({
  id: `vedantu-${subject}`, series: `One Shot Marathon, ${teacher}`, channel: 'Vedantu JEE English', lang: 'English', lists: [list],
});
const allen = (subject: string, list: StarterList): StarterOption => ({
  id: `allen-${subject}`, series: 'Aagaz 2026', channel: 'ALLEN NEET', lang: 'Hinglish', lists: [list],
});
/** A programming course: one long video (most full courses are), or a playlist. */
const code = (id: string, series: string, channel: string, lang: StarterOption['lang'], list: StarterList): StarterOption => ({
  id, series, channel, lang, lists: [list],
});
const video = (id: string, name: string, hours: number, chapters: number): StarterList => ({ id, name, lectures: 1, hours, chapters });
/** An ECE course: a playlist, or a few that go together (one channel's analog and digital communication). */
const ece = (id: string, series: string, channel: string, lang: StarterOption['lang'], ...lists: StarterList[]): StarterOption => ({
  id, series, channel, lang, lists,
});
const list = (id: string, name: string, lectures: number, hours: number): StarterList => ({ id, name, lectures, hours });
const GW = 'GATE Wallah (Physics Wallah)';

export const EXAMS: Exam[] = [
  {
    id: 'jee', name: 'JEE', about: 'JEE Main and Advanced', cta: 'JEE lectures', pick: 'each', unit: 'subject',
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
    id: 'neet', name: 'NEET', about: 'NEET UG', cta: 'NEET lectures', pick: 'each', unit: 'subject',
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
  {
    // The most-watched free full courses on YouTube for each language (December 2026), Hindi first, then English. A course
    // with chapters of its own goes before a more-watched one without (that one is cut into 30-minute parts).
    id: 'code', name: 'Programming', about: 'Learn to code', cta: 'Programming courses', pick: 'some', unit: 'language',
    heading: 'Learn to code',
    lead: 'Tap the languages you want to learn. Each has the most-watched free full courses on YouTube, in Hindi or English, already split into chapters. The first chapter starts right after you add them.',
    subjects: [
      {
        subject: 'C',
        options: [
          code('apna-c', 'C Language Tutorial for Beginners', 'Apna College', 'Hindi', video('irqbmMNs2Bo', 'C · Apna College', 10.5, 14)),
          code('harry-c', 'C Programming Full Course', 'CodeWithHarry', 'Hindi', video('aZb0iu4uGwA', 'C · CodeWithHarry', 10.1, 27)),
          code('fcc-c', 'C Programming Tutorial for Beginners', 'freeCodeCamp', 'English', video('KJgsSFOSQv0', 'C · freeCodeCamp', 3.8, 30)),
          code('bro-c', 'C Programming Full Course', 'Bro Code', 'English', video('xND0t1pr3KY', 'C · Bro Code', 6.9, 57)),
        ],
      },
      {
        subject: 'Python',
        options: [
          code('harry-python', 'Complete Python Course', 'CodeWithHarry', 'Hindi', video('UrsmFxEIp5k', 'Python · CodeWithHarry', 10.9, 33)),
          code('apna-python', 'Python Full Course', 'Apna College', 'Hindi', video('ERCMXc8x7mc', 'Python · Apna College', 10.4, 11)),
          code('fcc-python', 'Learn Python, Full Course for Beginners', 'freeCodeCamp', 'English', video('rfscVS0vtbw', 'Python · freeCodeCamp', 4.4, 35)),
          code('bro-python', 'Python Full Course', 'Bro Code', 'English', video('ix9cRaBkVe0', 'Python · Bro Code', 12, 77)),
        ],
      },
      {
        subject: 'C++',
        options: [
          code('harry-cpp', 'C++ Tutorials', 'CodeWithHarry', 'Hindi', { id: 'PLu0W_9lII9agpFUAlPFe_VNSlXW5uE0YL', name: 'C++ · CodeWithHarry', lectures: 74, hours: 21.9 }),
          code('cw-cpp', 'C++ in One Shot', 'College Wallah', 'Hindi', video('e7sAf4SbS_g', 'C++ · College Wallah', 11.7, 12)),
          code('fcc-cpp', 'C++ Tutorial for Beginners, Full Course', 'freeCodeCamp', 'English', video('vLnPwxZdW4Y', 'C++ · freeCodeCamp', 4, 31)),
          code('bro-cpp', 'C++ Full Course', 'Bro Code', 'English', video('-TkoO8Z07hI', 'C++ · Bro Code', 6, 60)),
        ],
      },
      {
        subject: 'Java',
        options: [
          code('harry-java', 'Java Tutorials for Beginners', 'CodeWithHarry', 'Hindi', { id: 'PLu0W_9lII9agS67Uits0UnJyrYiXhDS6q', name: 'Java · CodeWithHarry', lectures: 113, hours: 28.7 }),
          code('apna-java', 'Learn Java in 2 Hours', 'Apna College', 'Hindi', video('UmnCZ7-9yDY', 'Java · Apna College', 2.1, 23)),
          code('mosh-java', 'Java Full Course for Beginners', 'Programming with Mosh', 'English', video('eIrMbAQSU34', 'Java · Programming with Mosh', 2.5, 43)),
          code('bro-java', 'Java Full Course', 'Bro Code', 'English', video('xTtL8E4LzTQ', 'Java · Bro Code', 12, 71)),
        ],
      },
      {
        subject: 'HTML',
        options: [
          code('harry-html', 'Complete HTML Full Course', 'CodeWithHarry', 'Hindi', video('k2DSi1zGEc8', 'HTML · CodeWithHarry', 2.7, 15)),
          code('apna-html', 'Complete HTML with Notes and Code', 'Apna College', 'Hindi', video('HcOc7P5BMi4', 'HTML · Apna College', 2.1, 0)),
          code('ssd-html', 'HTML and CSS Full Course, Beginner to Pro', 'SuperSimpleDev', 'English', video('G3e-cpL7ofc', 'HTML · SuperSimpleDev', 6.5, 19)),
          code('bro-html', 'HTML and CSS Full Course', 'Bro Code', 'English', video('HGTJBPNC-Gw', 'HTML · Bro Code', 4, 42)),
        ],
      },
      {
        subject: 'CSS',
        options: [
          code('harry-css', 'Complete CSS Tutorial', 'CodeWithHarry', 'Hindi', video('Edsxf_NBFrw', 'CSS · CodeWithHarry', 8.4, 19)),
          code('apna-css', 'Complete CSS with Project, Notes and Code', 'Apna College', 'Hindi', video('ESnrn1kAD4E', 'CSS · Apna College', 7.3, 0)),
          code('fcc-css', 'CSS Tutorial, Full Course for Beginners', 'freeCodeCamp', 'English', video('OXGznpKZ_sA', 'CSS · freeCodeCamp', 11.1, 25)),
        ],
      },
      {
        subject: 'JavaScript',
        options: [
          code('apna-js', 'JavaScript Tutorial, Beginners to Pro', 'Apna College', 'Hindi', video('VlPiVmYuoqw', 'JavaScript · Apna College', 11.8, 14)),
          code('harry-js', 'Complete JavaScript Tutorial', 'CodeWithHarry', 'Hindi', video('hKB-YGF14SY', 'JavaScript · CodeWithHarry', 3.7, 33)),
          code('fcc-js', 'Learn JavaScript, Full Course for Beginners', 'freeCodeCamp', 'English', video('PkZNo7MFNFg', 'JavaScript · freeCodeCamp', 3.4, 100)),
          code('ssd-js', 'JavaScript Full Course, Beginner to Pro', 'SuperSimpleDev', 'English', video('EerdGm-ehJQ', 'JavaScript · SuperSimpleDev', 22.3, 27)),
        ],
      },
    ],
  },
  {
    // ECE (electronics and communication engineering), for B.Tech semesters and GATE: the most-watched free full
    // courses on YouTube for each core subject (December 2026), most-watched first, except that a finished course goes
    // before an unfinished one (Neso Academy's control systems stops after chapter 6). Each subject has one in English;
    // most also have a Hindi one and GATE Wallah's Hinglish one-shots (2-hour lectures without chapters, so they're cut
    // into 30-minute parts). Left out of the kept copies: shorts, trailers, practice-sheet notices and course adverts.
    id: 'ece', name: 'ECE', about: 'B.Tech and GATE', cta: 'ECE lectures', pick: 'some', unit: 'subject',
    topics: 'Networks, Electronics, Signals, Control, Communication, EMFT, Microprocessors, DSP',
    heading: 'Your ECE subjects',
    lead: 'Tap the subjects you’re studying, this semester or for GATE. Each has the most-watched free courses on YouTube, in English, Hindi or Hinglish, already split into chapters. The first chapter starts right after you add them.',
    subjects: [
      {
        subject: 'Network Theory',
        options: [
          ece('neso-network', 'Network Theory', 'Neso Academy', 'English', list('PLBlnK6fEyqRgLR-hMp7wem-bdVN1iEhsh', 'Network Theory · Neso Academy', 206, 28.7)),
          ece('rk-network', 'Network Analysis and Synthesis', 'R K Classes', 'Hindi', list('PLc3zKsWdO93cbo2mzxYz7Vpj9HvEaYT0W', 'Network Theory · R K Classes', 126, 22.4)),
          ece('funda-network', 'Network Theory', 'Engineering Funda', 'English', list('PLgwJf8NK-2e7AccPu8mUhhsJNol9uIKTJ', 'Network Theory · Engineering Funda', 277, 50.7)),
          ece('gw-network', 'GATE Crash Course 2026, one-shots', GW, 'Hinglish', list('PL3eEXnCBViH9LW7TOfUqrMn3BYT-muw_z', 'Network Theory · GATE Wallah', 9, 12.4)),
        ],
      },
      {
        subject: 'Electronic Devices',
        options: [
          ece('lbw-devices', 'Basic Electronics, Raj Kumar Thenua', 'Learn By Watch', 'Hindi', list('PLL13-1PjGvanUxa4XI5qGaGdrHSORZ-n-', 'Electronic Devices · Learn By Watch', 86, 14.6)),
          ece('funda-devices', 'Electronic Devices and Circuits (EDC)', 'Engineering Funda', 'English', list('PLgwJf8NK-2e5G05PTgyTTSVyzTOKRfmTn', 'Electronic Devices · Engineering Funda', 113, 24.7)),
          ece('gw-devices', 'EDC, GATE Crash Course 2026', GW, 'Hinglish', list('PL3eEXnCBViH_5AwG4GdgvYkMTOIEyTGJ-', 'Electronic Devices · GATE Wallah', 12, 20.4)),
        ],
      },
      {
        subject: 'Analog Electronics',
        options: [
          ece('neso-analog', 'Analog Electronics: diodes, BJT and FET', 'Neso Academy', 'English', list('PLBlnK6fEyqRiw-GZRqfnlVIBz9dxrqHJS', 'Analog Electronics · Neso Academy', 158, 25)),
          ece('aae-opamp', 'Op-Amps (operational amplifiers)', 'All About Electronics', 'English', list('PLwjK_iyK4LLDBB1E9MFbxGCEnmMMOAXOH', 'Op-Amps · All About Electronics', 34, 8.2)),
          ece('gw-analog', 'GATE Crash Course 2025, one-shots', GW, 'Hinglish', list('PL3eEXnCBViH9mVaWBhA3HGXOE5j0khkAJ', 'Analog Electronics · GATE Wallah', 12, 21.3)),
        ],
      },
      {
        subject: 'Digital Electronics',
        options: [
          ece('neso-digital', 'Digital Electronics', 'Neso Academy', 'English', list('PLBlnK6fEyqRjMH3mWf6kwqiTbT798eAOm', 'Digital Electronics · Neso Academy', 202, 29.7)),
          ece('gs-digital', 'Digital Logic, complete playlist', 'Gate Smashers', 'Hindi', list('PLxCzCOWd7aiGmXg4NoX6R31AsC5LeCPHe', 'Digital Electronics · Gate Smashers', 54, 6.7)),
          ece('aae-digital', 'Digital Electronics', 'All About Electronics', 'English', list('PLwjK_iyK4LLBC_so3odA64E2MLgIRKafl', 'Digital Electronics · All About Electronics', 229, 43.4)),
          ece('gw-digital', 'GATE 2025 Series, one-shots', GW, 'Hinglish', list('PL3eEXnCBViH_fJ9kJXiR4K1-9dQa67SfG', 'Digital Electronics · GATE Wallah', 14, 21.9)),
        ],
      },
      {
        subject: 'Signals and Systems',
        options: [
          ece('neso-signals', 'Signals and Systems', 'Neso Academy', 'English', list('PLBlnK6fEyqRhG6s3jYIU48CqsT5cyiDTO', 'Signals and Systems · Neso Academy', 313, 48.3)),
          ece('funda-signals', 'Signals and Systems', 'Engineering Funda', 'English', list('PLgwJf8NK-2e7VdLw7PebRTcZXb_4nKeVh', 'Signals and Systems · Engineering Funda', 210, 28.8)),
          ece('gw-signals', 'GATE Crash Course 2025, one-shots', GW, 'Hinglish', list('PL3eEXnCBViH8Mer8Pn-I53Ntlz1k-UEjE', 'Signals and Systems · GATE Wallah', 7, 9.9)),
        ],
      },
      {
        subject: 'Control Systems',
        options: [
          ece('funda-control', 'Control Engineering', 'Engineering Funda', 'English', list('PLgwJf8NK-2e43et6qbo4IqYSJCv-6kN90', 'Control Systems · Engineering Funda', 207, 36.4)),
          ece('neso-control', 'Control Systems, chapters 1 to 6', 'Neso Academy', 'English', list('PLBlnK6fEyqRhqzJT87LsdQKYZBC93ezDo', 'Control Systems · Neso Academy', 87, 16.1)),
          ece('douglas-control', 'Classical Control Theory', 'Brian Douglas', 'English', list('PLUMWjy5jgHK1NC52DXXrriwihVrYZKqjk', 'Control Systems · Brian Douglas', 46, 10)),
          ece('gw-control', 'GATE Crash Course 2025, one-shots', GW, 'Hinglish', list('PL3eEXnCBViH9qIl0vB-8a5vodNlPlkxq5', 'Control Systems · GATE Wallah', 10, 20.6)),
        ],
      },
      {
        subject: 'Communication',
        options: [
          ece('funda-comm', 'Analog and Digital Communication', 'Engineering Funda', 'English',
            list('PLgwJf8NK-2e7uyUYrpgUUQowmRuKxRdwp', 'Analog Communication · Engineering Funda', 97, 18.3),
            list('PLgwJf8NK-2e5PngHbdEadEun5XPvnn00N', 'Digital Communication · Engineering Funda', 119, 26)),
          ece('aae-comm', 'Analog and Digital Communication', 'All About Electronics', 'English', list('PLwjK_iyK4LLArUHRm3SvPLT0XWlVhpl4h', 'Communication · All About Electronics', 33, 5.4)),
          ece('lbw-comm', 'Communication Systems, Raj Kumar Thenua', 'Learn By Watch', 'Hindi', list('PLL13-1PjGvalLfcWL7EBUPseLjivFcLWo', 'Communication · Learn By Watch', 80, 13.1)),
          ece('gw-comm', 'GATE Crash Course 2025, one-shots', GW, 'Hinglish', list('PL3eEXnCBViH_JXlj-j6DLk0SrDj50OPyV', 'Communication · GATE Wallah', 6, 13.4)),
        ],
      },
      {
        subject: 'Electromagnetics',
        options: [
          ece('funda-emt', 'Electromagnetic Theory', 'Engineering Funda', 'English', list('PLgwJf8NK-2e4I_YltJja47CwZJkzNWK89', 'Electromagnetics · Engineering Funda', 129, 24.4)),
          ece('gw-emft', 'EMFT, GATE Crash Course 2025', GW, 'Hinglish', list('PL3eEXnCBViH8w7NoAqJfgTaohDVz-sp6Q', 'Electromagnetics · GATE Wallah', 16, 36.5)),
        ],
      },
      {
        subject: 'Microprocessors',
        options: [
          ece('e4u-mpmc', 'Microprocessors and Microcontrollers, Bhanu Priya', 'Education 4u', 'English', list('PLrjkTql3jnm8HbdMwBYIMAd3UdstWChFH', 'Microprocessors · Education 4u', 63, 10.2)),
          ece('funda-8085', '8085 Microprocessor and Interfacing', 'Engineering Funda', 'English', list('PLgwJf8NK-2e5vHwmowy_kGtjq9Ih0FzwN', '8085 Microprocessor · Engineering Funda', 97, 18.4)),
          ece('vertex-8086', '8086 Microprocessor and Interfacing', 'The Vertex', 'Hindi', list('PLd7ZnpYrrolq6T74tVCuhxlqX_627_Rhy', '8086 Microprocessor · The Vertex', 71, 27.7)),
        ],
      },
      {
        subject: 'DSP',
        options: [
          ece('easy-dsp', 'Digital Signal Processing, complete course', 'Easy Electronics', 'English', list('PLOuGMjEXHeeDOx0VGAyqKLOmKAuuBxwRu', 'DSP · Easy Electronics', 50, 15.8)),
          ece('funda-dsp', 'Digital Signal Processing', 'Engineering Funda', 'English', list('PLgwJf8NK-2e48gQ7yi8K7d4L0gvA4XYKp', 'DSP · Engineering Funda', 68, 17.1)),
        ],
      },
    ],
  },
];

/** 178 h, 11 h, 4.5 h, 50 min */
export const hrs = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${h < 10 ? Math.round(h * 2) / 2 : Math.round(h)} h`);
/** What an option is, in one line: "Hinglish · 26 lectures · 179 h", "English · one video, 52 chapters · 12 h",
 *  "Hindi · one video in 30-minute parts · 2 h". */
export function facts(o: StarterOption): string {
  const n = o.lists.reduce((a, l) => a + l.lectures, 0), h = o.lists.reduce((a, l) => a + l.hours, 0);
  const one = o.lists.length === 1 && oneVideo(o.lists[0]) ? o.lists[0] : null;
  const what = one ? (one.chapters ? `one video, ${one.chapters} chapters` : `one video in ${PART_MIN}-minute parts`) : `${n} ${n === 1 ? 'lecture' : 'lectures'}`;
  return `${o.lang} · ${what} · ${hrs(h)}${o.lists.length > 1 ? ` · ${o.lists.length} playlists` : ''}`;
}

export const examOf = (id: string | null | undefined): Exam | null => EXAMS.find((e) => e.id === id) ?? null;
export const allOptions = (): StarterOption[] => EXAMS.flatMap((e) => e.subjects.flatMap((s) => s.options));
export const optionById = (id: string): StarterOption | null => allOptions().find((o) => o.id === id) ?? null;
/** The starter a YouTube link points to (so pasting a starter's link uses the copy too): its playlist, or for a link
 *  without one (or with YouTube's endless "mix"), its video. */
export function starterFor(link: string): StarterList | null {
  const pl = playlistId(link);
  const id = pl && !pl.startsWith('RD') ? pl : ytId(link);
  if (!id) return null;
  for (const o of allOptions()) for (const l of o.lists) if (l.id === id) return l;
  return null;
}

/** Is this starter already one of your courses? */
export const hasList = (s: Store, id: string) => s.courses.some((c) => c.id === id && s.videos.some((v) => v.course === id));
export const hasOption = (s: Store, o: StarterOption) => o.lists.every((l) => hasList(s, l.id));

/** The kept copy of a starter, in the format importLectures() takes. null when it can't be read (no Supabase,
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

/** Only well-formed copies of this starter go in (the copy comes from the network). */
export function checkShare(x: unknown, id: string): Share | null {
  const d = x as Share;
  if (!d || typeof d !== 'object' || !Array.isArray(d.v) || d.p?.id !== id) return null;
  const v = d.v.filter((it) => it && typeof it.y === 'string' && /^[\w-]{11}$/.test(it.y));
  return v.length ? { p: { id, t: String(d.p.t || '') }, v } : null;
}

/** Add a starter to your courses, under its short name (e.g. "Physics · PW Manzil 2026"); a single long video becomes a
 *  course with that one lecture. Lectures with no chapters are cut into PART_MIN-minute parts, so there is still
 *  something to tick off. Adding it again only updates. */
export function addStarter(s: Store, list: StarterList, data: Share, examId: string | null, nowMs = Date.now()): ImportResult {
  const r = importLectures(s, { p: { id: list.id, t: list.name }, v: data.v }, PART_MIN, nowMs);
  if (r.course) {
    r.course.title = list.name; // the short name, also when it was added before under YouTube's long title
    if (examId) r.course.starter = examId;
  }
  return r;
}
