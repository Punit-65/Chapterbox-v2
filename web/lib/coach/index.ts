// 🧭 The study coach: one planner for every course, built around your real day. Ported from chapterbox/coach.
//
// How it plans:
// * a day never gets more than the free time between your commitments and meals, so missed work can't pile up
// * deadlines first: each deadline subject gets what it MUST do today, then (earliest deadline first) its steady share;
//   a deadline that can't be met any more gets at most 60% of a day, so it doesn't make the others late too
// * the rest is shared by priority, and no subject goes past its own daily limit (which includes its practice)
// * long videos are cut into equal parts (no scraps), real chapters stay whole, short videos share a session
// * free stretches are filled in time order; each goes to the subject owed the biggest part of its share whose next part
//   fits; subjects take turns (at most 2 in a row, 4 if a deadline is in danger); the hardest goes first while you're fresh
//
// The ML "brain" (🤖 Insights) can feed it: your learned pace per subject, predicted chapter difficulty and the time of
// day you really study. Without a brain it uses your settings and the title rules.
export * from './schedule';
export * from './planner';
export * from './advice';
export * from './export';
