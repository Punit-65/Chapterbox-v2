# Plan: ChapterBox as a website

Why: the Streamlit app needs a server that stays on. This folder is the same app rebuilt in Next.js, hosted on
**Cloudflare Pages** (Punit's choice, Dec 2026). It keeps the backup JSON format, so data moves both ways at any time.

Choices (guesses are marked):
- **Next.js in `/web`** of the same repo, built as a **static site** (`output: 'export'`): every page runs in the
  browser. Cloudflare Pages serves the files; Cloudflare lists static Next.js on Pages as a supported way to run it.
- **Server parts are Cloudflare Pages Functions** in `web/functions/` (today only `/api/youtube`, which needs the
  YouTube API key). Later ones (Claude features) go there too. *Guess: if the app ever needs real server rendering,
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
  `tests/cards.test.ts`). Two differences, on purpose: how hard an unrated chapter looks comes from its title alone
  until 🤖 Insights' model comes in phase 3 (the Streamlit app also learns from your ratings once you have 4), and
  reviews planned before you switch spaced review off wait until it's on again instead of still showing up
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
  📖 Self study gets today's self-study sessions, 💡 ideas and the daily self-study time; the week review. *On purpose:
  until 🤖 Insights comes in, the coach plans from your settings and the title rules (no learned pace or difficulty
  yet), like the Streamlit app's coach without its models, and its messages leave out the forecast chances*
- 🤖 Insights and the four models (`chapterbox/ml.py`); *guess: they run fine in the browser, since they only
  train on your own data*
- 🧠 Quiz me and 🏷 topic names with Claude (a Pages Function with the Anthropic key as a Secret)
- Optional: keep the Streamlit app and this site in sync automatically (today you move data with a backup file)

## Phase 4: retire Streamlit (only when you say so)
- Once every page is here and you've used it for a while, the Streamlit app can be archived. Not before.
