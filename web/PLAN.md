# Plan: ChapterBox as a website

Why: the Streamlit app needs a server that stays on. This folder is the same app rebuilt in Next.js, hosted on
**Cloudflare Pages** (Punit's choice, Dec 2026). It keeps the backup JSON format, so data moves both ways at any time.

Choices (guesses are marked):
- **Next.js in `/web`** of the same repo, built as a **static site** (`output: 'export'`): every page runs in the
  browser. Cloudflare Pages serves the files; Cloudflare lists static Next.js on Pages as a supported way to run it.
- **Server parts are Cloudflare Pages Functions** in `web/functions/`: `/api/youtube` (needs the YouTube API key) and
  `/api/ai` (🧠 and 🏷, needs the Anthropic API key). *Guess: if the app ever needs real server rendering,
  the move is Cloudflare Workers with vinext or the OpenNext adapter.*
- **Supabase** for Google sign-in and data, the same free project as 👥 Friends. Each person's data is one JSON row
  (`supabase/web.sql`), the same shape as a backup, so nothing needs converting. *Guess: one row is fine up to a few
  MB of data, which is years of study. If it ever gets slow, we split it into tables.*
- **Two devices at once**: the same three-way merge as the Streamlit app's gist storage, ported to TypeScript.

## Phase 1: a usable core (this PR)
- Google sign-in, data saved to your account, a browser copy as a safety net
- Hosting on Cloudflare Pages: a static site plus the `/api/youtube` Pages Function
- 🏠 Home (today, streak, subjects, this week), ▶️ Watch (chapter player, ticks, notes, ratings, split),
  📚 Courses (add by link with a YouTube API key, 📥 bookmark, split, import/download backups), ⚙️ Settings
- Tests: model, backups, bookmark format, two-device saves; a browser check; GitHub runs them

## Phase 2: the daily tools
- ✅ 📖 Self study: timer (synced through your data, `py.run`), your own material, adding past time, log
- ✅ 🃏 flashcards and 🔁 spaced reviews (the website's schedule, checked against the Streamlit app's code in
  `tests/cards.test.ts`). One difference, on purpose: reviews planned before you switch spaced review off wait until
  it's on again instead of still showing up. (Until phase 3c, how hard an unrated chapter looks came from its title
  alone; now 🤖 Insights' model learns it from your ratings once you have 4, as in the Streamlit app)
- ✅ 🔎 Search (checked against the Streamlit app's search in `tests/search.test.ts`)
- ✅ 👥 Friends: groups, invite codes and the board, on the same Supabase tables the Streamlit app uses (so friends on
  either app see each other), checked against the Streamlit app's board in `tests/social.test.ts` and in a browser
  against a pretend Supabase (`e2e/cloud.mjs`). Sharing starts only when you press 👥 Start. Found on the way and fixed
  in both apps: your numbers went up as an "insert or update" without your name, which Postgres refuses even when your
  row is there (it checks required fields first), so they now go up as an update of your row
- ✅ ❓ confusing moments on Watch, and on Home: today's tasks (your own to-dos), 🎯 D-days, the 📆 study calendar and
  your daily goal, plus the ⛶ focus timer (checked against the Streamlit app in `tests/home.test.ts`). The coach's
  planned sessions in today's tasks came with 🧭 Coach in phase 3

## Phase 3: the planner and the models
- ✅ 🧭 Coach's planner (`lib/coach/`, ported from `chapterbox/coach/`): settings, free time, sleep, the day-by-day
  plan, today's plan, deadlines, the coach's messages, fix options, the week table and the calendar file. Checked
  against the Streamlit app in 23 situations, every day of each full plan (`tests/coach.test.ts`; the fixture is made
  by `tests/fixtures/coach_fixture.py`). Same arithmetic as Python (its rounding, its float sums), so both apps make
  the same plan to the minute
- ✅ 🧭 Coach's page and its 5-step setup; Home's today's tasks with the coach's sessions and a ▶ on every subject
  (checked against the Streamlit app's board in `tests/session.test.ts`); a coach session on Watch plays just its part;
  📖 Self study gets today's self-study sessions, 💡 ideas and the daily self-study time; the week review. Since 3c the
  coach also plans with what the models learned, and its messages and 🎯 deadlines give the chances to finish on time
- ✅ 🤖 Insights and the four models (`lib/ml.ts` and `lib/np.ts`, ported from `chapterbox/ml.py`): real pace per
  subject, best study times, the finish forecast and how hard each chapter will be for you, used by the coach, Watch
  and Self study wherever the Streamlit app uses them; the five tabs with their charts (`components/Charts.tsx`), and
  🤖 Retrain now in Settings. They train in the browser on your own data only. Checked against the Streamlit app in
  `tests/ml.test.ts` (the fixture is made by `tests/fixtures/ml_fixture.py`): numpy's random numbers (PCG64, and
  MT19937 for its cross-validation) and its sums are reproduced exactly, so the forecast is the same, future by
  future; pace and difficulty match to 1e-9. Two small differences: the best-times model is solved exactly (Newton's
  method) where scikit-learn's solver stops a little early, so a chance can differ by about 0.002; and chapters that
  look equally similar can be listed in another order (numpy's own order for ties depends on the computer)
- ✅ 🧠 Quiz me and 🏷 topic names with Claude (`lib/ai.ts`, `lib/aiapi.ts` and `lib/aiclient.ts`, ported from
  `chapterbox/ai.py`): the Pages Function `functions/api/ai.ts` asks Claude with the Anthropic key (a Secret) and the
  official SDK, for signed-in accounts listed in `AI_USERS` only, and builds the requests itself (browsers send only a
  chapter's details), with the same words, model, effort and checks as the Streamlit app. The 📥 bookmark's subtitles
  are kept in the open tab only, never saved; they are forgotten on sign-out. Checked in `tests/ai.test.ts`,
  `tests/aiapi.test.ts` (through the real SDK against a pretend API) and `e2e/cloud.mjs`. Small differences: the
  site needs that `AI_USERS` list (the Streamlit app has one owner), and a reload of the tab keeps the subtitles
- Optional: keep the Streamlit app and this site in sync automatically (today you move data with a backup file)

## Beyond the Streamlit app
- ✅ 📎 PDFs and pictures kept with your own material (📖 Self study → My material; `lib/files.ts`,
  `components/Files.tsx`, `supabase/storage.sql`). Signed in, they go to your own folder in a private Supabase Storage
  bucket that only you can read, add to or delete from; the site without Supabase keeps them in the browser
  (IndexedDB). Your data only lists them, so backups and saves stay small. 25 MB a file, 100 MB an account and 800 MB
  for everyone together (checked by the database, so the free plan's 1 GB is never passed); big phone photos are made
  smaller (2400 pixels on the long side) before they go up. Checked in `tests/files.test.ts`, `e2e/smoke.mjs` and
  `e2e/cloud.mjs` (a pretend Storage), and the rules on a real Postgres

## Phase 4: retire Streamlit (only when you say so)
- Once every page is here and you've used it for a while, the Streamlit app can be archived. Not before.
