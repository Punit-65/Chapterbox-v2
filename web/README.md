# 🎬 ChapterBox website (Next.js, for Vercel)

The ChapterBox Streamlit app, rebuilt as a website that Vercel can host: faster pages, a real Google sign-in, and your
data saved to your account so it follows you to every device. It uses the **same JSON as a ChapterBox backup**, so you
can move your data between this site, the Streamlit app and the old website at any time.

The Streamlit app in the folder above keeps working as before. Nothing here changes it.

## What's here now (phase 1)

| Page | What it does |
|---|---|
| 🏠 Home | Today's study time, your streak, every subject with its progress and ▶ Continue, and this week's study time |
| ▶️ Watch | Plays one chapter at a time (from its start to its end, then the next one by itself), the course's chapters beside it with ✓ ticks, All / To do, ⏮ ⏭ (Shift+P / Shift+N), notes per chapter, 😀😐😵 ratings, ✂️ split a lecture with no chapters |
| 📚 Courses | Add a playlist or lecture by its link (needs a YouTube API key, below), the 📥 Grab chapters bookmark (no key needed), split lectures into parts, import a backup (adds only, never removes), download a backup |
| ⚙️ Settings | Your account, where your data is, your time zone, a copy of your data kept in the browser as a safety net |

Coming next (still in the Streamlit app for now): 🧭 Coach, 📖 Self study, 🤖 Insights, 🔎 Search, 👥 Friends,
flashcards and reviews. See [PLAN.md](PLAN.md).

## Put it online (Vercel + Supabase + Google): about 15 minutes

You need three free accounts. If you already set up 👥 Friends for the Streamlit app, you have the Supabase project
and Google sign-in already: skip to step 2 and only do the parts marked **new**.

### 1. Supabase and Google sign-in

Follow [supabase/README.md](../supabase/README.md) steps 1 to 3 (make the project, run `setup.sql`, turn on Google).

### 2. Supabase: the table for your data (**new**)

1. In Supabase: **SQL Editor → New query** → paste all of [`supabase/web.sql`](../supabase/web.sql) → **Run**.
   It makes one table, `stores`, where each person can only read and write their own row.

### 3. Vercel

1. Sign in at [vercel.com](https://vercel.com) with your GitHub account → **Add New… → Project** → import
   `Chapterbox-v2`.
2. **Root Directory: `web`** (click Edit next to it). The framework is found by itself (Next.js).
3. **Environment Variables**, add:
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://<project>.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = `sb_publishable_...` (the **publishable** key; never the secret one)
   - `YOUTUBE_API_KEY` (optional, step 5)
4. **Deploy**. Your site is at `https://<name>.vercel.app`.

### 4. Supabase: let Google send people back to your site (**new**)

In Supabase: **Authentication → URL Configuration**:
- **Site URL**: `https://<name>.vercel.app`
- **Redirect URLs → Add URL**: `https://<name>.vercel.app/**` (and `http://localhost:3000/**` if you run it on a laptop).
  Keep the `*.streamlit.app` one if the Streamlit app also signs in.

Google itself needs no change: it sends people to Supabase, and Supabase sends them to your site.

### 5. Optional: a YouTube API key, so "Add" can read playlists by itself

YouTube blocks most requests from servers like Vercel's, so without a key, add courses with the 📥 bookmark.
1. [console.cloud.google.com](https://console.cloud.google.com) (the same Google project as the sign-in is fine) →
   **APIs & Services → Library → YouTube Data API v3 → Enable**.
2. **Credentials → Create credentials → API key**. Click it → **API restrictions → Restrict key → YouTube Data API v3**.
3. Add it in Vercel as `YOUTUBE_API_KEY`, then **Deployments → ⋯ → Redeploy**.

The free quota (10,000 units a day) is about 100 playlists a day. Only signed-in people can use it. The API gives the
chapters written in video descriptions; for YouTube's automatic chapters, use the 📥 bookmark.

### 6. Bring your data

In the Streamlit app: **📚 Courses → Download backup**. On the new site: **📚 Courses → Import a backup**. Importing
only adds: nothing already on the site is removed, and lectures in both keep every tick and note.

## Run it on your laptop

```bash
cd web
cp .env.example .env.local      # fill in the values, or leave the Supabase ones empty
npm install
npm run dev                     # http://localhost:3000
```

With no Supabase values, the site skips sign-in and keeps your data in the browser (handy for trying it out).

## Tests

```bash
npm test             # the data model, backups, the 📥 bookmark's format, saving from two devices at once
npx tsc --noEmit     # types
npm run build && npx next start -p 3100 & npm run e2e     # a real browser: import, tick, reload (needs Playwright)
```

GitHub runs the first three on every push.

## How saving works

Each change is saved about a second later (watch time every 15 seconds). Every save carries the version it started
from; if your phone saved in the meantime, the site brings the phone's changes in first (ticks from both stay, study
time adds up, the farthest point watched wins) and saves again. The same rules as the Streamlit app's gist storage.
