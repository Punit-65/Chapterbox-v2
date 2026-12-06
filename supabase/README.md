# 👥 Friends: set up the shared project (once, about 5 minutes)

The 👥 Friends page works like YPT's groups: everyone has an account, makes or joins groups with an invite code, and sees a live board of everyone's study time. All of it lives in **one free Supabase project** that you and your friends share. One person sets it up; everyone else only pastes two lines into their app's secrets.

## 1. Make the project (one person)

1. Sign up at [supabase.com](https://supabase.com) (free, no card needed) and click **New project**. Any name, any database password (you won't need it in the app), the region closest to you.
2. Open **SQL Editor → New query**, paste all of [`setup.sql`](setup.sql) and click **Run**. It makes the tables and the rules for who can see what. Running it again later is safe.
3. Open **Authentication → Sign In / Providers → Email** and turn **Confirm email** off, then save. *(Optional, but simpler: with it on, each friend must click a link in an email before their first login, and Supabase's free email service only sends a few emails an hour.)*
4. Open **Project Settings → API Keys** and copy the **publishable** key (it starts with `sb_publishable_`). Your project's URL is on the project's home page (or under **Connect**): `https://<something>.supabase.co`.

Never use the **secret** key (`sb_secret_...`) in the app or give it to anyone: it ignores all the rules.

## 2. Add it to every friend's app

Each of you, in your app's **Settings → Secrets** on Streamlit Cloud (or `.streamlit/secrets.toml` on a laptop), add:

```toml
[social]
url = "https://<something>.supabase.co"
key = "sb_publishable_..."
```

The publishable key is meant to be shared: on its own it can't read anything. Each person only sees the people in groups they joined, and only changes their own numbers.

## 3. Use it

Open **👥 Friends**, create an account, then **Make a group** and send its 8-character invite code to your friends (they use **Join a group**). The board refreshes every minute. You stay logged in, on all your devices, until you press **Log out**.

## What is shared

With the people in your groups: your name, a short status line, your study time per day, your daily goal, your streak, whether a timer is running and your time zone. Never your courses, notes, flashcards or anything else.

## Good to know

- Free Supabase projects are paused after about a week with no use at all. Using the app keeps it awake; a paused project can be resumed from the Supabase dashboard with its data intact.
- A forgotten password: the project owner can help from **Authentication → Users** in Supabase.
- Limits in `setup.sql`: up to 50 people in a group, 20 groups per person, 10 groups made per person.
