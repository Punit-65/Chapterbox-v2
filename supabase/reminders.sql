-- ChapterBox 🔔 daily reminders: a notification at the time you pick, even when the site is closed (Android, Windows,
-- Mac, Linux; on iPhone and iPad once ChapterBox is on the Home Screen). Free: Web Push needs no paid service, email
-- account or API key. Run this once in the same Supabase project, after setup.sql and web.sql (SQL Editor → New query
-- → paste → Run). Safe to run again. Then:
--   1. Edge Functions → deploy supabase/functions/reminders as "reminders", with "Verify JWT" off (it checks its own
--      token). It makes its own key pair (VAPID) the first time it runs and keeps it in private.keys.
--   2. Put your project's address below (project_url) if it isn't this project's.
-- Every 5 minutes pg_cron looks for reminders that are due and, only when there are some, calls the function.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create schema if not exists private;
revoke all on schema private from public;
create table if not exists private.keys (
  name  text primary key,
  value text not null
);
revoke all on private.keys from public;
-- the token pg_cron sends to the function (made here, it never leaves the database except in that call)
insert into private.keys (name, value) values ('reminders_cron', encode(extensions.gen_random_bytes(24), 'hex'))
  on conflict (name) do nothing;
do $$
declare project_url text := 'https://hnpljncowxjehujfuzzx.supabase.co'; -- ← your project's URL (Project Settings → API)
begin
  insert into private.keys (name, value) values ('reminders_url', project_url || '/functions/v1/reminders')
    on conflict (name) do update set value = excluded.value;
end $$;

-- ---------- your reminder, and your devices ----------
create table if not exists public.reminders (
  user_id    uuid primary key,                                      -- (an account that is deleted gets none)
  enabled    boolean not null default true,
  at_min     smallint not null check (at_min between 0 and 1439),  -- the time, in minutes after midnight on your clock
  tz         text not null,                                        -- your time zone (checked when saved)
  day        date,                                                 -- the day the numbers below are for
  today      integer check (today between 0 and 86400),            -- seconds studied that day
  goal       integer check (goal between 0 and 86400),             -- that day's goal (0: a day off)
  streak     integer check (streak between 0 and 100000),
  since      timestamptz,                                          -- a timer is running since then
  sent       date,                                                 -- the day (your clock) the last reminder went
  updated_at timestamptz not null default now()
);
alter table public.reminders enable row level security; -- no policies: only the functions below read or write it
revoke all on public.reminders from anon, authenticated;

create table if not exists public.push_subs (
  endpoint   text primary key,                 -- the browser's push address (one per browser, per site)
  user_id    uuid not null,
  p256dh     text not null,                    -- the browser's keys for encrypting what is sent to it
  auth       text not null,
  active     boolean not null default true,    -- false: turned off on that browser, or the browser unsubscribed
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subs (user_id);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon, authenticated;

-- this browser gets your reminders (a browser shared by two people gets the reminders of whoever turned them on last)
create or replace function public.save_push_sub(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if length(p_endpoint) > 1000 or p_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/' then
    raise exception 'This browser''s push service isn''t supported';
  end if;
  if p_p256dh !~ '^[A-Za-z0-9_-]{86,88}=*$' or p_auth !~ '^[A-Za-z0-9_-]{21,24}=*$' then raise exception 'Bad push keys'; end if;
  insert into push_subs (endpoint, user_id, p256dh, auth, active) values (p_endpoint, auth.uid(), p_p256dh, p_auth, true)
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
      active = true, created_at = now();
  update push_subs set active = false where user_id = auth.uid() and active and endpoint in
    (select endpoint from push_subs where user_id = auth.uid() and active order by created_at desc offset 10); -- 10 browsers at most
end $$;

-- this browser stops getting your reminders
create or replace function public.drop_push_sub(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  update push_subs set active = false where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- your reminder (on or off, the time, your time zone) and the day's numbers it uses to say the right thing
create or replace function public.set_reminder(p_enabled boolean, p_at integer, p_tz text, p_day date, p_today integer,
                                               p_goal integer, p_streak integer, p_since timestamptz) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_at is null or p_at < 0 or p_at > 1439 then raise exception 'Pick a time'; end if;
  if p_tz is null or not exists (select 1 from pg_timezone_names where name = p_tz) then raise exception 'Unknown time zone'; end if;
  insert into reminders (user_id, enabled, at_min, tz, day, today, goal, streak, since, updated_at)
  values (auth.uid(), coalesce(p_enabled, true), p_at, p_tz, p_day, least(greatest(p_today, 0), 86400),
          least(greatest(p_goal, 0), 86400), least(greatest(p_streak, 0), 100000), p_since, now())
  on conflict (user_id) do update set
    enabled = excluded.enabled, at_min = excluded.at_min, tz = excluded.tz, day = excluded.day, today = excluded.today,
    goal = excluded.goal, streak = excluded.streak, since = excluded.since, updated_at = now(),
    sent = case when reminders.at_min <> excluded.at_min or reminders.tz <> excluded.tz then null else reminders.sent end;
end $$;

-- the public half of the site's push key pair, which browsers need to subscribe (null until the function first ran)
create or replace function public.push_key() returns text
language sql stable security definer set search_path = public as $$
  select value from private.keys where name = 'vapid_public';
$$;

revoke all on function public.save_push_sub(text, text, text), public.drop_push_sub(text),
  public.set_reminder(boolean, integer, text, date, integer, integer, integer, timestamptz), public.push_key() from public, anon;
grant execute on function public.save_push_sub(text, text, text), public.drop_push_sub(text),
  public.set_reminder(boolean, integer, text, date, integer, integer, integer, timestamptz) to authenticated;
grant execute on function public.push_key() to anon, authenticated;

-- ---------- for the Edge Function only (service role) ----------
create or replace function public.push_vapid() returns json
language sql stable security definer set search_path = public as $$
  select value::json from private.keys where name = 'vapid_private';
$$;
create or replace function public.push_vapid_set(p_jwk json, p_pub text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from private.keys where name = 'vapid_private') then return; end if; -- the first pair stays
  insert into private.keys (name, value) values ('vapid_private', p_jwk::text), ('vapid_public', p_pub)
    on conflict (name) do nothing;
end $$;

-- due now: on, with a browser to send to, not sent yet today (your clock), and within 3 hours after your time
create or replace function private.due_reminders() returns setof public.reminders
language sql stable set search_path = public as $$
  select r.* from public.reminders r
  where r.enabled
    and exists (select 1 from auth.users u where u.id = r.user_id)
    and exists (select 1 from public.push_subs s where s.user_id = r.user_id and s.active)
    and (r.sent is null or r.sent < (now() at time zone r.tz)::date)
    and (extract(hour from now() at time zone r.tz) * 60 + extract(minute from now() at time zone r.tz))::int
        between r.at_min and r.at_min + 179;
$$;

create or replace function public.reminders_due(p_token text) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if p_token is null or not exists (select 1 from private.keys where name = 'reminders_cron' and value = p_token) then
    raise exception 'Not allowed';
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'user_id', r.user_id, 'local_day', to_char(now() at time zone r.tz, 'YYYY-MM-DD'),
      'day', r.day, 'today', r.today, 'goal', r.goal, 'streak', r.streak, 'since', r.since,
      'subs', (select json_agg(json_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
               from push_subs s where s.user_id = r.user_id and s.active),
      -- the friend (someone in one of your groups) who studied most today, for "Riya studied 2h today"
      'friend', (select json_build_object('name', p.name, 'today', p.today) from profiles p
                 where p.id <> r.user_id and p.day = (now() at time zone r.tz)::date and p.today >= 1800
                   and exists (select 1 from members a join members b on a.group_id = b.group_id
                               where a.user_id = r.user_id and b.user_id = p.id)
                 order by p.today desc limit 1)))
    from private.due_reminders() r), '[]'::json);
end $$;

create or replace function public.reminders_done(p_token text, p_users uuid[], p_gone text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_token is null or not exists (select 1 from private.keys where name = 'reminders_cron' and value = p_token) then
    raise exception 'Not allowed';
  end if;
  update reminders set sent = (now() at time zone tz)::date where user_id = any(coalesce(p_users, '{}'));
  update push_subs set active = false where endpoint = any(coalesce(p_gone, '{}')); -- browsers that unsubscribed
end $$;

revoke all on function public.push_vapid(), public.push_vapid_set(json, text), public.reminders_due(text),
  public.reminders_done(text, uuid[], text[]) from public, anon, authenticated;
grant execute on function public.push_vapid(), public.push_vapid_set(json, text), public.reminders_due(text),
  public.reminders_done(text, uuid[], text[]) to service_role;

-- ---------- every 5 minutes ----------
create or replace function private.reminders_tick() returns void
language plpgsql security definer set search_path = public as $$
declare u text; t text;
begin
  select value into u from private.keys where name = 'reminders_url';
  select value into t from private.keys where name = 'reminders_cron';
  if u is null or t is null or not exists (select 1 from private.due_reminders()) then return; end if;
  perform net.http_post(url := u, body := '{}'::jsonb, timeout_milliseconds := 60000,
                        headers := jsonb_build_object('content-type', 'application/json', 'x-cron-token', t));
end $$;
revoke all on function private.reminders_tick(), private.due_reminders() from public;

select cron.schedule('chapterbox-reminders', '*/5 * * * *', 'select private.reminders_tick()');
