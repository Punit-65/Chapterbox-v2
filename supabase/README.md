# 👥 Friends: setup (one person, once)

Friends works like YPT: everyone signs in (with Google, or an email and password), makes or joins groups with an invite code, and sees a live board of everyone's study time. It all lives in **one free Supabase project** that you and your friends share. One person does the steps below; friends only do step 4.

## 1. Supabase project (3 minutes)

1. Sign up at [supabase.com](https://supabase.com) (free) → **New project** (any name and database password).
2. **SQL Editor → New query** → paste all of [`setup.sql`](setup.sql) → **Run**.
3. **Authentication → URL Configuration → Redirect URLs → Add URL**: `https://*.streamlit.app/**` (and `http://localhost:8501/**` if you also run the app on a laptop). Without this, Google sends people to the wrong address after signing in.

## 2. Google sign-in (5 minutes)

1. In Supabase open **Authentication → Sign In / Providers → Google** and copy the **Callback URL** it shows (`https://<project>.supabase.co/auth/v1/callback`). Keep this tab open.
2. Go to [console.cloud.google.com](https://console.cloud.google.com), create a project, open **Google Auth Platform** and click **Get started**: app name *ChapterBox*, your email, audience **External**.
3. **Clients → Create client → Web application**. Under **Authorized redirect URIs** add the Callback URL from step 1. Create, then copy the **Client ID** and **Client secret**.
4. **Audience → Publish app** (otherwise only people you list as test users can sign in).
5. Back in Supabase (the Google provider from step 1): turn it on, paste the Client ID and Client secret, **Save**.

## 3. Copy two values

**Project Settings → API Keys**: the **publishable** key (`sb_publishable_...`). Your project URL is on the project's home page (`https://<project>.supabase.co`). Never use the **secret** key.

## 4. Everyone: add them to your app

In your app's **Settings → Secrets** on Streamlit Cloud (or `.streamlit/secrets.toml` on a laptop):

```toml
[social]
url = "https://<project>.supabase.co"
key = "sb_publishable_..."
```

Then press **Continue with Google** (on 🏠 Home the first time the app opens, or on 👥 Friends). The same Google sign-in is used everywhere in the app, on all your devices. Make a group and send its 8-character invite code to your friends, or join theirs.

## Good to know

- Email and password sign-in works too (under *Or use an email and password*). If you use it, turn **Confirm email** off in **Authentication → Sign In / Providers → Email**: the free plan only sends a few emails an hour.
- What friends see: your name, a status line, your study time per day, your daily goal, your streak and whether a timer is running. Never your courses or notes. Only people in your groups see anything.
- A free project pauses after a week with no use at all; using the app keeps it awake, and **Resume** in the Supabase dashboard brings it back with its data.
- Limits: 50 people per group, 20 groups per person.
- The website's *Continue as guest* (web/README.md step 4b, [`guests.sql`](guests.sql)): guests can't use Friends; the database refuses them too.
- On your own domain (not `*.streamlit.app`)? Add `app_url = "https://your.domain"` under `[social]` and that address to the Redirect URLs (step 1.3).
