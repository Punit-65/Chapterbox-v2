// Someone new: their first 5 minutes of study, and the chapter to go on with. Until they have studied 5 minutes, Home
// shows only what gets them there (app/page.tsx) and Watch shows how far they are (components/FirstDay.tsx).
import { courseVideos, nextUp, ownerOf, studied, ytOwners, type Course, type Part, type Store, type Video } from './model';
import { playable } from './watch';

/** Study time (seconds) after which someone isn't new any more: their first 5 minutes. */
export const FIRST_GOAL = 300;

/** All the study time ever counted, in seconds: video that really played and timed study, on every day. */
export function studiedEver(s: Store): number {
  let n = 0;
  for (const d of Object.values(s.stats || {})) n += studied(d);
  return n;
}

/** Still new: came in through the first-day page (/start, which marks settings.start) and has studied under 5 minutes
 *  in all. (Accounts from before that page, or brought in with a backup, aren't treated as new.) */
export const isNewcomer = (s: Store) => !!s.settings?.start && studiedEver(s) < FIRST_GOAL;

/** The chapter to go on with: the next one not done in the lecture you were on, else in your first YouTube subject that
 *  has one left. null when there is nothing to watch. */
export function firstUp(s: Store): { v: Video; p: Part } | null {
  const os = ytOwners(s);
  const cur = s.videos.find((v) => v.id === s.currentId);
  const mine = playable(cur) ? ownerOf(s, cur) : null;
  for (const o of mine ? [mine, ...os.filter((x) => x !== mine)] : os) {
    const n = nextUp(s, o);
    if (n && playable(n.v)) return n;
  }
  return null;
}

/** The lecture to start with after adding these courses (the first one that has a lecture to play, in this order), or
 *  else these single lectures (ids). */
export function firstLecture(s: Store, courses: Pick<Course, 'id'>[], loose: string[] = []): Video | null {
  for (const c of courses) {
    const course = s.courses.find((x) => x.id === c.id);
    const v = course ? courseVideos(s, course).find((x) => playable(x)) : undefined;
    if (v) return v;
  }
  for (const id of loose) {
    const v = s.videos.find((x) => x.id === id);
    if (playable(v)) return v;
  }
  return null;
}
