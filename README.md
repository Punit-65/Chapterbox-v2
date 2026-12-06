# 🎬 ChapterBox · Python + ML

ChapterBox splits long YouTube lectures and playlists into chapter videos, and its **🧭 Coach** plans all your courses together inside the time you really have. This is the Python version (a [Streamlit](https://streamlit.io) app) with four small machine-learning models that learn from **your own** study history.

| Page | What it does |
|---|---|
| 🏠 Home | Like YPT: today's study time big and ticking, your subjects with ▶ and their time today, today's tasks (the coach's plan + your own to-dos), 🎯 D-days, a ⛶ full-screen focus timer, the 📆 study calendar, the coach's tips, and on Sundays 🗓 your week in review (what you studied, what slipped, what's coming next week) |
| ▶️ Watch | Like the website: a player that plays one chapter (its own 0:00 → end, auto-plays the next), the lecture's chapters beside it (thumbnails, ✓ done, ⭐ revise, All / To do / Revise), your playlists in the sidebar, ❓ confusing moments (jump back, write what confused you, clear them), keys (Space, ← →, Shift+N/P, F), notes and ratings |
| 📖 Self study | Study without a video: a timer (with a 🌱 *Just 5 minutes* start), adding time you already studied, your own books, notes, question banks and topic lists (planned by the coach like a course), 💡 ideas for self-study time, 🃏 flashcards, and a log |
| 🧭 Coach | A 5-step setup (sleep, your week, study time, subjects, check), then today on the clock, the next days, deadlines with your chances to make them, one-click fixes, a 4-week timetable (CSV, Excel, calendar file), the 🗓 week review any day |
| 🤖 Insights | What the four models learned and how sure they are |
| 📚 Courses | Add a playlist or lecture (with every chapter, or split into parts), the 📥 Grab chapters bookmark, add by hand, import or download a backup |
| 🔎 Search | One box for your chapter names, your notes and your flashcards; ▶ Open jumps to the chapter |
| 👥 Friends | Like YPT's groups: an account, groups you make or join with an invite code, a live board of everyone's study time (today, this week, this month), who's studying right now, goals and streaks |
| ⚙️ Settings | Where your data lives, ⏪ restore an earlier copy (the end of any earlier day: the gist keeps every version; on your laptop one copy a day is kept for 30 days), time zone, spaced review |

## 🌐 The website version (Next.js, on Cloudflare Pages)

A rebuild of this app as a website for Cloudflare Pages, with Google sign-in and your data saved to your account, is in
[`web/`](web/README.md) (setup steps there; what comes next in [web/PLAN.md](web/PLAN.md)). It uses the same backup
format, so you can move your data between the two with **Download backup** and **Import**.

## Run it on your laptop

You need Python 3.11 or newer.

```bash
pip install -r requirements.txt
streamlit run app.py
```

It opens at http://localhost:8501. Your data is saved in `chapterbox_data.json` next to `app.py` (set `CHAPTERBOX_DATA` to keep it somewhere else).

### Bring your data from the website

On the website: **⋯ → Export**. Here: **📚 Courses → Import a ChapterBox backup**. Your courses, progress, notes, ratings, history and coach settings all come along, and the models learn from that history straight away.

Going back works too: **📚 Courses → Download backup**, then **⋯ → Import** on the website.

## Put it online for free (Streamlit Community Cloud)

1. Push this folder to a GitHub repo.
2. Go to [share.streamlit.io](https://share.streamlit.io), click **Create app**, pick the repo and set the main file to `app.py`.
3. Online, files are wiped every time the app restarts, so your data goes to a **private GitHub gist** instead:
   - Make a token at [github.com/settings/tokens](https://github.com/settings/tokens): **Fine-grained token → Account permissions → Gists: Read and write**.
   - In the app's **Settings → Secrets**, paste this (see `.streamlit/secrets.toml.example`):

     ```toml
     [storage]
     github_token = "github_pat_..."

     [auth]
     password = "something only you know"
     ```
   - Open the app's **⚙️ Settings** page and click **Create my private gist**. Add the `gist_id = "..."` line it shows under `[storage]` in your secrets and reboot the app.
4. Set your time zone in ⚙️ Settings (it starts on Asia/Kolkata), because the server may be in another country.

The password matters: without it, anyone with your app's link could see and change your data (⚙️ Settings warns you if it's missing).

**Open on your phone and your laptop at the same time?** That's fine. Before saving, the app checks whether the other one saved in the meantime and brings those changes in first: chapters ticked on either side stay ticked, study time from both adds up, and if you changed the same thing on both, the one you're saving from wins.

**👥 Friends** (optional): accounts and study groups like YPT, through one free Supabase project that you and your friends share. Sign in with Google (or email). One person sets it up once ([supabase/README.md](supabase/README.md)), then everyone adds its `[social]` url and publishable key to their app's secrets.

**Getting chapters online:** YouTube often blocks requests that come from cloud servers, so the online app may not be able to read a lecture's chapters (it tells you when that happens). Two fixes on the **📚 Courses** page:
- **📥 Grab chapters bookmark** (on a computer): drag it to your bookmarks bar once, open a YouTube playlist and click it. It reads the chapters in your own browser and sends them to the app (big playlists: it gives you a 📋 copy button, paste into the box). Your progress and notes are kept when real chapters replace parts.
- **✂️ Split into parts**: lectures with no chapters are split into equal parts (20 min by default, you choose when adding). There's a ✂️ button for lectures you already have, on each course and on the Watch page.

## 🧠 Help from Claude (optional)

With an Anthropic API key in the app's secrets, two things turn on. Without one, nothing changes.

```toml
[ai]
anthropic_api_key = "sk-ant-..."     # make one at console.anthropic.com
```

- **🧠 Quiz me on this chapter** (▶ Watch, under the flashcards): Claude writes 5 multiple-choice questions on the chapter.
  Answer them right there, then keep the ones you missed (or all) as 🃏 flashcards.
- **🏷 Topic names for split parts**: lectures with no chapters that were split into equal parts get a topic name for
  each part ("Limit laws" instead of "Part 2"), from what is said in it. The subtitles come with the 📥 Grab chapters
  bookmark (it reads them in your browser, since YouTube blocks the server), so re-drag the bookmark once to get the new version.
  Subtitles are kept only while the app is open, never in your saved data; while they are there, quizzes use them too.

Each quiz or naming is one request to Claude (`claude-opus-5-5`), billed to that key.

## How the coach plans

- It never plans while you sleep. You set when you wake up and go to bed (weekends can be different), and it keeps time free after waking up and before bed (30 minutes each by default). If you're still up after midnight, it's still "yesterday" until your bedtime.
- A day never gets more than the free time between your commitments and meals, so missed work can't pile up.
- Deadlines come first: each deadline subject gets what it must do today, then its steady share. A deadline that can't be met any more gets at most 60% of a day, so it doesn't make the others late too.
- The rest is shared by priority, and no subject goes past its own daily limit (practice included).
- Long videos are cut into equal parts, real chapters stay whole, short videos share a session.
- Something you add for today can run past midnight (a late show from 11 PM to 1 AM), and if you study past midnight, something in the small hours counts as tonight.
- Subjects take turns (at most 2 sessions in a row), the hardest goes first while you're fresh, and breaks are built in.
- Today's plan stays the same until your settings or your day change, or you press ↻ Re-plan.

## 🏠 Home (YPT style)

- **The clock**: today's study time as `HH:MM:SS`, ticking while a timer runs, with your daily goal and streak.
- **Subjects**: each with its time today. ▶ starts it: a lecture course opens the player on today's planned session
  (or where you left off) with the timer on; your own material and ✏️ *Other study* (anything without a subject) are
  a timer right on Home. While one runs, the others wait.
- **Today's tasks**: the coach's sessions on the clock (▶ Start, ✓ when done), your own to-dos (add, tick, remove;
  undone ones carry over to the next day), and reviews or flashcards that are due.
- **🎯 D-days**: add an exam or goal date to count down to; subject deadlines from the coach show up by themselves.
- **⛶ Focus**: a full-screen timer (true full screen where the browser allows it; the screen stays on).
- **📆 Study calendar**: each day coloured by how long you studied (the website's calendar), month by month.

## 📖 Self study

Everything you study without a video counts: toward your daily goal, your streak and the coach's plan.

- **Your own material.** Paste a topic list, one topic per line, with the time if you know it (`45m`, `1h 30m`, `1:15`, `- 90`) or the pages (`p. 12-40`, at the minutes per page you choose). It becomes a subject in the coach with your times as study time (no 1.5× on top), and long topics are split by pages or minutes. Tick topics, keep notes, or edit the list later (progress is kept).
- **The timer.** Pick a subject and what you're doing (reading, solving questions, notes, revising, flashcards). 🌱 *Just 5 minutes* sets a tiny goal for days when starting is the hard part. When you finish you can fix the minutes (forgot to stop it?), add a note, and for a topic say whether you finished it or how far you got.
- **Add time you already studied**, up to a week back, and remove log entries if you made a mistake.
- **A daily self-study block.** In ⚙ Coach settings (or on the page) choose how much of each study day to keep for your own study, first or last thing, and on which days. It's part of your daily time, not extra, and the coach suggests what to do with it: ❓ open doubts, 🃏 due cards, ✍️ practice for today's lectures, 😵 hard chapters, ⭐ starred ones, the next topic of your material.
- **🃏 Flashcards** in the website's format and schedule, so cards work in both: make them under a chapter on ▶️ Watch or a topic of your material, or from notes (`Q:` / `A:` lines or `term :: meaning`), review what's due, export for Anki.
- **The pace model** learns how good your time estimates are for your own material, apart from video pace (it can go below 1× if you're faster than you thought). 🤖 Insights has a 📖 Self study tab: watching vs studying on your own, what you did, on which subject.
- Backups keep your material in a part the website ignores (it would show it as broken videos), and importing it back brings it all back.

## The four models

All of them train on your data only, retrain by themselves when it changes, and fall back to your own settings until they have enough to go on.

| Model | Learns from | What it changes | Starts after |
|---|---|---|---|
| ⏱ **Real pace** | How long your timed sessions really took vs. the video they covered, plus the website's sittings and rewatching | How long each subject's sessions are and when it finishes. Pulled toward your own setting until there's enough evidence (Bayesian shrinkage), and harder chapters take longer | ~3 sessions |
| 🕐 **Best times** | Which hours you study (website sittings, timed sessions) and which planned sessions you really did (logistic regression, recent weeks count more) | Where the coach starts your day | ~5 study days |
| 📈 **Finish forecast** | How much of each day's plan you usually do, per weekday | Your chance to make each deadline and your likely finish dates, from 400 simulated futures where missed work is caught up the way the coach re-plans | Uses a starting guess until 5 days of history |
| 🔴 **Hard chapters** | Your 😀😐😵 ratings, plus ❓ confusion marks and rewatching as weaker hints (text features of titles + position and length, ridge regression on top of the title rules) | Which chapters are marked hard, and which go first in a session | 4 ratings (with 12+ it also checks itself on chapters it never saw) |

You can switch the pace and best-times models off in 🤖 Insights or in ⚙ Coach settings.

## Project layout

```
app.py                  pages and the optional password
chapterbox/model.py     the data (same JSON as the website's backups), chapters, reviews, stats
chapterbox/coach/       the planner: schedule (settings, free time), planner (filling the days), advice (what the coach
                        tells you, fix options), export (week table, calendar file); all of it as coach.<name>
chapterbox/ml.py        the four models
chapterbox/storage.py   a local file or a private gist, and backups
chapterbox/youtube.py   links, chapter lists, reading YouTube pages (+ yt-dlp), the 📥 bookmark, splitting
chapterbox/ui/          the pages
tests/                  pytest: the planner's rules in 8 situations, the models, storage (two devices at once too),
                        YouTube helpers, the app's actions (sessions, ticking, deleting), self study, and every page
```

## Tests

```bash
pip install pytest ruff
python -m pytest
ruff check .
```

GitHub runs both on every push (Python 3.11, 3.12 and 3.13, see `.github/workflows/tests.yml`). The app runs on Streamlit 1.56 or newer; the page tests use Streamlit's test runner, which needs 1.66 or newer.
