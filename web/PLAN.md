# Plan: ChapterBox on Vercel

Why: Vercel runs short-lived functions, not a server that stays on, so the Streamlit app can't run there. This folder
is the same app rebuilt in Next.js. It keeps the backup JSON format, so data moves both ways at any time.

Choices (guesses are marked):
- **Next.js in `/web`** of the same repo; Vercel builds only that folder. The Streamlit app stays as it is.
- **Supabase** for Google sign-in and data, the same free project as 👥 Friends. Each person's data is one JSON row
  (`supabase/web.sql`), the same shape as a backup, so nothing needs converting. *Guess: one row is fine up to a few
  MB of data, which is years of study. If it ever gets slow, we split it into tables.*
- **Pages run in the browser** and talk to Supabase directly; the server only does what needs a secret (the YouTube
  API key).
- **Two devices at once**: the same three-way merge as the Streamlit app's gist storage, ported to TypeScript.

## Phase 1: a usable core (this PR)
- Google sign-in, data saved to your account, a browser copy as a safety net
- 🏠 Home (today, streak, subjects, this week), ▶️ Watch (chapter player, ticks, notes, ratings, split),
  📚 Courses (add by link with a YouTube API key, 📥 bookmark, split, import/download backups), ⚙️ Settings
- Tests: model, backups, bookmark format, two-device saves; a browser check; GitHub runs them

## Phase 2: the daily tools
- 📖 Self study (timer, your own material, log), 🃏 flashcards and spaced reviews (the website's schedule)
- 🔎 Search, ❓ confusing moments, Home's to-dos and 🎯 D-days, ⛶ focus timer, 📆 study calendar
- 👥 Friends: groups, invite codes and the board, on the same Supabase tables the Streamlit app uses
  (so friends on either app see each other)

## Phase 3: the planner and the models
- 🧭 Coach: the 5-step setup and the planner (`chapterbox/coach/`, about 1,000 lines of Python to port with its tests)
- 🤖 Insights and the four models (`chapterbox/ml.py`); *guess: they run fine in the browser, since they only
  train on your own data*
- 🧠 Quiz me and 🏷 topic names with Claude (a server route with the Anthropic key)
- Optional: keep the Streamlit app and this site in sync automatically (today you move data with a backup file)

## Phase 4: retire Streamlit (only when you say so)
- Once every page is here and you've used it for a while, the Streamlit app can be archived. Not before.
