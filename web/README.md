# 🎬 ChapterBox website (Next.js, on Cloudflare Pages)

The ChapterBox Streamlit app, rebuilt as a website: faster pages, a real Google sign-in, and your data saved to your
account so it follows you to every device. It uses the **same JSON as a ChapterBox backup**, so you can move your data
between this site, the Streamlit app and the old website at any time.

It's a static site (every page runs in your browser and talks to Supabase directly) plus two small Cloudflare Pages
Functions: one reads YouTube with your API key, the other asks Claude with yours. So it runs on Cloudflare Pages' free
plan with nothing to keep running.

The Streamlit app in the folder above keeps working as before. Nothing here changes it.

## What's here now

| Page | What it does |
|---|---|
| 🚀 First day | Someone new picks JEE, NEET, programming, ECE or something else, and the popular free one-shot series for each subject (or the courses for the languages or ECE subjects they tap) are added with one tap (kept copies of the playlists, already in chapters, so no waiting for YouTube), and the first chapter plays right away, with "your first 5 minutes" filling up under it. Until those 5 minutes, Home is short (▶ Continue, the reminder offer, subjects, friends); reaching them offers the daily reminder. An invite link joins its group first (/join), and Home offers making a group. Every step can be skipped; Home sends only brand-new accounts there |
| 🏠 Home | Like YPT: today's study time ticking (a running timer included) against your daily goal, 🔥 your streak in big (days in a row with at least a minute of study; days off don't break it) and your best one, a 🔔 daily reminder with one tap (and 📲 on phones, putting ChapterBox on the home screen), 🎯 D-days to count down to (exams, goal dates, and the coach's subject deadlines), today's tasks (the coach's sessions on the clock, the one to do now with ▶ Start, reviews and flashcards that are due, and your own to-dos; ones not done carry over to the next day), every subject with ▶ to start its timer on what comes next (the coach's session for it, the next chapter or the next topic), 👥 what your friends did today ("Riya studied 2h 10m today", with a 👋 WhatsApp nudge for those who haven't started), the 📆 study calendar (a month at a time, ✓ on days you reached your goal), this week's study time, the week review on Sundays and what the coach says |
| ▶️ Watch | Like the old ChapterBox website: each chapter plays as its own clip (its own 0:00 → end and progress bar, our own controls instead of YouTube's: play, ❓, speed, mute, full screen; keys Space, ← →, Shift+N / Shift+P, F), then the next one by itself. Beside it the lecture's chapters (thumbnail, part number, length, how hard, ✓ done, ☆ revise; All / To do / ⭐ Revise) and, on wide screens, your playlists with their lectures. Under it ⏮ Prev, ↺ Restart, ☆ Revise, Mark done, Next ⏭, 😀😐😵 ratings, ❓ confusing moments (say what it was, jump back to it later, clear it), notes and 🃏 flashcards per chapter, 🧠 *Quiz me on this chapter* (with Claude, step 6), ✂️ split a lecture with no chapters. A coach session plays just its planned part of a chapter, and ⏱ *Time my study of this chapter* teaches the coach your real pace |
| 📖 Self study | Study without a video: a ⏱ timer (with a 🌱 *Just 5 minutes* start) that keeps running on your other devices, your own books, notes, question banks and topic lists (one topic per line, with times like `45m`, `1:15` or pages `p. 12-40`), 📎 PDFs and pictures kept with each of them (open them from there; big phone photos are made smaller first), adding time you already studied, and a log. It counts towards your study time and streak, and the timer shows on every page, with ⛶ Focus for a full-screen timer that keeps the screen on. The coach's self-study sessions for today, 💡 ideas for your self-study time (confusing moments to clear up, practice, hard chapters, due reviews) and how much self-study time a day the coach should plan |
| 🧭 Coach | Plans your study to the minute, the same plan as the Streamlit app's coach (checked in tests): five steps to set it up (😴 sleep, 📅 your week, ⏱ study time, 📚 subjects with deadlines and priorities, ✅ check & save), then 📍 today on a clock (how your energy is today, a day off, ↻ re-plan from now, busy times), 📆 the next days and the week as a table (download it as a calendar file or a CSV), 🎯 each subject's deadline with what is left and when it will finish, 🤖 its chance to make it from your real habits, with 🛠 ways to fix one that runs late, and the 🗓 week review |
| 🤖 Insights | Four small models trained on your own history, the same as the Streamlit app's (checked in tests): ⏱ how long an hour of video really takes you per subject, 🕐 the hours you really study (a week heatmap and your best 2-hour windows), 📈 hundreds of possible futures for each subject's finish date and its chance to make its deadline, 🔴 which coming chapters will be hard for you (from your 😀😐😵 ratings), and 📖 watching vs studying on your own over the last 30 days. Switches for whether the plan uses your learned pace and best times. Every chart can show its numbers as a table |
| 🃏 Flashcards and 🔁 reviews | Cards under any chapter or topic: write them, or turn `Q: …` / `A: …` lines and `term :: meaning` in your notes into cards in one click. Practise them (keys: Space, then 1 to 4) on the same schedule as the ChapterBox app, so cards move both ways in a backup, and download them for Anki. Chapters you rate 😵 Hard or star come back for quick reviews after 1, 3, 7, 16 and 35 days (switch it off in ⚙️ Settings) |
| 🔎 Search | One box for your chapter names, your notes and your flashcards (every word has to be there, in any order), with ▶ Open to go straight to the chapter |
| 👥 Friends | Study groups like YPT: make a group and invite friends with its link (on WhatsApp, the share sheet, or copied: `/join?code=…` shows whose group it is and joins with one tap, even through sign-up), or join one with its invite code, and a live board of everyone's study time (today, this week, this month), who is studying right now, goals and streaks. The same groups as the Streamlit app's 👥 Friends, so friends on either app see each other. Nothing is shared until you press 👥 Start, and then only your name, a status line, your study time per day, your goal, your streak and whether a timer is running |
| 📚 Courses | 🚀 Popular free courses for JEE and NEET (one tap per subject), programming (C, Python, C++, Java, HTML, CSS and JavaScript, in Hindi or English: tap the languages you want) and ECE (B.Tech and GATE: network theory, electronic devices, analog and digital electronics, signals and systems, control, communication, electromagnetics, microprocessors and DSP, in English, Hindi or Hinglish: tap the subjects you're studying), add a playlist or lecture by its link (works without setup, better with a YouTube API key, step 5), the 📥 Grab chapters bookmark (no key needed), split lectures into parts (with Claude, step 6, the parts get 🏷 topic names from what is said in them), import a backup (adds only, never removes), download a backup |
| ⚙️ Settings | Your account, where your data is, your time zone, your daily goal, spaced review on or off, 🤖 retrain the models now, 🧠 whether Claude is on for you, a copy of your data kept in the browser as a safety net, 🔔 Daily reminder (a notification at the time you pick, even when ChapterBox is closed, and none on days you've already reached your goal; or a repeating event in Google Calendar, Apple Calendar or Outlook) and 📲 Install the app |
| 👤 Guests | *Continue as guest* on the landing page: no Google needed, and everything works the same (saved to a guest account in Supabase, so it survives reloads) except 👥 Friends, which shows 🔒 with a button to sign in. *Save my progress with Google* (⚙️ Settings, or the locked Friends page) adds Google to that same account, so nothing moves; if that Google account already has ChapterBox, the guest's lectures, ticks and study time are added to it (the account's own settings stay). A guest can't sign back in after signing out, so Settings warns first. Needs step 4b |
| 📲 The app | ChapterBox installs like an app from the browser (Chrome, Edge, Samsung Internet: one tap in ⚙️ Settings; iPhone and iPad: Share → Add to Home Screen): an icon on the home screen that opens full screen, with shortcuts to the timer, Watch and Friends. It opens without a connection too (the pages you've opened, with your data from the copy in the browser) |

Phases 1 to 3 are done. What's left is in [PLAN.md](PLAN.md).

If you use both this site and the Streamlit app with the same Google account, your tile on the 👥 Friends board shows
the numbers of whichever one sent them last: each app counts from its own copy of your data until you move it across
with a backup.

## Put it online (Cloudflare Pages + Supabase + Google): about 15 minutes

You need three free accounts: Cloudflare, Supabase and Google Cloud. If you already set up 👥 Friends for the Streamlit
app, you have the Supabase project and Google sign-in already: start at step 2.

### 1. Supabase and Google sign-in

Follow [supabase/README.md](../supabase/README.md) steps 1 to 3 (make the project, run `setup.sql`, turn on Google).

### 2. Supabase: the table for your data

In Supabase: **SQL Editor → New query** → paste all of [`supabase/web.sql`](../supabase/web.sql) → **Run**. It makes
one table, `stores`, where each person can only read and write their own row.

Then a new query with all of [`supabase/storage.sql`](../supabase/storage.sql) → **Run**, for the 📎 PDFs and pictures
people keep with their material. It makes a private storage bucket, `materials`, where each person can only see, add
and delete their own files: 25 MB a file, 100 MB an account, and 800 MB for everyone together, so the free plan's 1 GB
is never passed (change the numbers in the file and run it again for more). Without it the site works, and adding a
file says it isn't switched on yet.

Then a new query with all of [`supabase/starters.sql`](../supabase/starters.sql) → **Run**, for the 🚀 popular courses
someone new adds with one tap: a table, `starters`, with each course's lectures and chapters (a playlist, or one long
video), which everyone can read and only a write key kept inside the database can change. Fill it as the file says.
Without it (or for a course it doesn't have) the site reads the course from YouTube instead, which is slower.

Then, for 🔔 daily reminders, a new query with all of [`supabase/reminders.sql`](../supabase/reminders.sql) → **Run**
(put your project's URL in it first, where it says `project_url`), and deploy the function in
[`supabase/functions/reminders`](../supabase/functions/reminders) under the name `reminders` with **Verify JWT** off
(it checks its own token): with the [Supabase CLI](https://supabase.com/docs/guides/cli),
`supabase functions deploy reminders --no-verify-jwt --project-ref <your project ref>` from the repository's folder.
Every 5 minutes the database looks for reminders that are due and only then calls the function, which sends them as
Web Push notifications: free, with no email service or API key (it makes its own key pair the first time it runs and
keeps it in the database). Without it the site offers a calendar reminder instead.

### 3. Cloudflare Pages

1. Sign up or log in at [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create
   application** → choose **Pages** (if it offers a Worker first, pick the Pages option) → **Import an existing Git
   repository** → connect GitHub, pick `Chapterbox-v2` → **Begin setup**.
2. **Project name**: this becomes your address, `https://<name>.pages.dev` (for example `chapterbox`).
3. **Production branch**: `main`. **Framework preset**: **Next.js (Static HTML Export)**. Then check:
   - **Build command**: `npx next build`
   - **Build output directory**: `out`
   - **Root directory (advanced)** → **Path**: `web`
4. **Environment variables (advanced)** → add these two (as plain text, not secrets: the build needs to read them, and
   they are safe to be public):
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://<project>.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = `sb_publishable_...` (the **publishable** key; never the secret one)
5. **Save and Deploy**. After a minute or two your site is at `https://<name>.pages.dev`.

Every push to `main` deploys again by itself. If you change a variable later, redeploy so it takes effect
(**Deployments** → the latest one → **⋯** → **Retry deployment**).

### 4. Supabase: let Google send people back to your site

In Supabase: **Authentication → URL Configuration**:
- **Site URL**: `https://<name>.pages.dev`
- **Redirect URLs → Add URL**: `https://<name>.pages.dev/**` (and `http://localhost:3000/**` if you run it on a laptop).
  Keep the `https://*.streamlit.app/**` one if the Streamlit app also signs in.

Google itself needs no change: it sends people to Supabase, and Supabase sends them to your site. Using your own domain
later? Add it in the Pages project under **Custom domains**, and add `https://your.domain/**` here too.

### 4b. Supabase: guests ("Continue as guest")

1. **Authentication → Sign In / Providers**: turn on **Allow anonymous sign-ins** and **Allow manual linking** (the
   second lets a guest add Google later and keep everything) → **Save**.
2. **SQL Editor → New query** → paste all of [`supabase/guests.sql`](../supabase/guests.sql) → **Run**. It keeps guests
   out of 👥 Friends tables and functions; nothing else changes.
3. Recommended against bots making lots of guests: **Authentication → Attack Protection** → CAPTCHA (Cloudflare
   Turnstile). Supabase also allows only 30 guest sign-ins per hour from one IP address.

Guests are rows in `auth.users` with `is_anonymous = true` (in the dashboard's Users list they show as *Anonymous*).
Count real people with `select count(*) from auth.users where not is_anonymous;`. A guest who adds Google becomes a
normal account (`is_anonymous` turns false, same id).

### 5. Recommended: a YouTube API key, so "Add" reads playlists reliably

Without a key, "Add" still tries: it reads YouTube's public web data a few lectures at a time (lib/ytfree.ts). YouTube
sometimes blocks that from servers, so then people are pointed to the Grab chapters bookmark. With a key it uses the
official API, and falls back to the key-less way if the key fails (for example when the day's quota is used up).
1. [console.cloud.google.com](https://console.cloud.google.com) (the same Google project as the sign-in is fine) →
   **APIs & Services → Library → YouTube Data API v3 → Enable**.
2. **Credentials → Create credentials → API key**. Click it → **API restrictions → Restrict key → YouTube Data API v3**.
3. In the Pages project: **Settings → Variables and Secrets → Add** → type **Secret**, name `YOUTUBE_API_KEY`, paste the
   key → **Save**. Then redeploy (step 3, last paragraph).

**⚙️ Settings → Adding YouTube links** shows whether the site has the key. The free quota (10,000 units a day) is about 100 playlists a day. Only people signed in to your site can use it. The
API gives the chapters written in video descriptions; for YouTube's automatic chapters, use the 📥 bookmark.

### 6. Optional: Claude, for 🧠 quizzes and 🏷 topic names

With an Anthropic API key, ▶ Watch gets 🧠 *Quiz me on this chapter*: 5 questions on the chapter (from what is said in it
when the 📥 bookmark brought the lecture's subtitles, else from its title and your notes), answered right there, and the
ones you missed can become 🃏 flashcards. And lectures split into equal parts get 🏷 topic names instead of "Part 1,
Part 2…", from what is said in each part (the 📥 bookmark brings subtitles for lectures without chapters; they are kept
only while the site is open and never saved). Claude is asked by the site's Cloudflare function, so the key never
reaches a browser.
1. [console.anthropic.com](https://console.anthropic.com) → **API keys → Create key**, and copy it.
2. In the Pages project: **Settings → Variables and Secrets → Add** → type **Secret**, name `ANTHROPIC_API_KEY`, paste
   the key → **Save**.
3. **Add** again → type **Text**, name `AI_USERS`, value: the email address you sign in with (more than one: separate
   them with commas; `*` lets everyone who signs in use it). Each answer uses a little of your Anthropic credit (a few
   cents), so only the accounts listed here get 🧠 and 🏷.
4. Redeploy (step 3, last paragraph). ⚙️ Settings on the site then says ✅ On.

It asks `claude-opus-5-5` at low effort, with server-side fallbacks on: if Claude declines a question, the API asks
another Claude model by itself.

### 7. Bring your data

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
`npm run dev` doesn't run the Cloudflare function, so adding by link only works on Cloudflare; to try everything the
way Cloudflare runs it: `npm run build`, then `npx wrangler pages dev out` (http://localhost:8788).

## Tests

```bash
npm test             # the data model, backups, the 📥 bookmark's format, saving from two devices, the YouTube and Claude functions
npx tsc --noEmit     # types
npm run build        # the static site in out/
npx wrangler pages dev out --port 3100 &   # serve it like Cloudflare does (needs wrangler)
npm run e2e          # a real browser: import, tick, reload, play, ❓, the bookmark, self study, 📎 files, ⛶ focus, Home, flashcards, search, the coach (needs Playwright)
```

The signed-in site (Google sign-in, saving to your account, 👥 Friends, 🧠 quizzes and 🏷 topic names, 📎 files in
your own folder) has its own browser check, against a pretend Supabase and a pretend Claude inside the script, so
nothing real is touched:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://fakeproj.supabase.co NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test npm run build
npx wrangler pages dev out --port 3100 &
npm run e2e:cloud    # then build again without those two values before npm run e2e
npm run e2e:dayone   # the same build: someone new from a WhatsApp invite, JEE starters straight into the first chapter, first 5 minutes, short Home, programming, ECE
npm run e2e:guest    # the same build: 👤 continue as guest, 🔒 Friends, saving to Google (new or existing account)
npm run e2e:app      # the same build: 📲 installing, opening offline, 🔔 reminders (Settings, Home, a push arriving, iPhone), 🔥 streak
```

`e2e:app` needs Playwright's full Chromium (`npx playwright install chromium`), as the smaller headless shell says
notifications are blocked. Sending a real push (the function's encryption and signature) is checked in `npm test`
against the published test vectors.

GitHub runs the first three on every push.

## How saving works

Each change is saved about a second later (watch time every 15 seconds). Every save carries the version it started
from; if your phone saved in the meantime, the site brings the phone's changes in first (ticks from both stay, study
time adds up, the farthest point watched wins) and saves again. The same rules as the Streamlit app's gist storage.
📎 Files go straight to your own folder in Supabase Storage when you add them: your data only lists them, and a backup
lists them without holding them.
