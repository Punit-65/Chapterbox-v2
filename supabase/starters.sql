-- ChapterBox 🚀 starter courses: popular free YouTube courses (JEE, NEET, programming, ECE) with their lectures and
-- chapters, read once from YouTube and kept here, so someone new adds their subjects with one tap, even when YouTube
-- won't answer the site. Run this once in the same Supabase project (SQL Editor → New query → paste → Run). Safe to run
-- again.
-- Everyone can read them. They are written only through put_starter() with the write key kept in private.keys (the
-- private schema isn't reachable through the API). The list of courses is in web/lib/starters.ts; each is a playlist
-- (id = playlist id) or one long video (id = its 11-character video id, and v holds just that video).
-- To fill or refresh one, read its lectures (YouTube id, title, length in seconds, chapters as [start, title]) into
-- the JSON below and call put_starter(key, id, json). Without a row, the site reads that course from YouTube.

create schema if not exists private;
revoke all on schema private from public;
create table if not exists private.keys (
  name  text primary key,
  value text not null
);
revoke all on private.keys from public;
insert into private.keys (name, value) values ('starters_write', encode(extensions.gen_random_bytes(24), 'hex'))
  on conflict (name) do nothing;

create table if not exists public.starters (
  id         text primary key check (id ~ '^[A-Za-z0-9_-]{10,64}$'),   -- the YouTube playlist id (or video id)
  data       jsonb not null check (pg_column_size(data) < 800000),     -- {p: {id, t}, at, v: [{y, t, d, c: [[start, title]]}]}
  updated_at timestamptz not null default now()
);
alter table public.starters enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'starters' and policyname = 'anyone reads') then
    create policy "anyone reads" on public.starters for select to anon, authenticated using (true);
  end if;
end $$;
grant select on public.starters to anon, authenticated;
revoke insert, update, delete on public.starters from anon, authenticated;

create or replace function public.put_starter(p_key text, p_id text, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_key is null or not exists (select 1 from private.keys where name = 'starters_write' and value = p_key) then
    raise exception 'Not allowed';
  end if;
  insert into starters (id, data, updated_at) values (p_id, p_data, now())
    on conflict (id) do update set data = excluded.data, updated_at = now();
end $$;
revoke all on function public.put_starter(text, text, jsonb) from public;
grant execute on function public.put_starter(text, text, jsonb) to anon, authenticated;

-- After filling them, give the write key a new value, so the one you used can't write again:
--   update private.keys set value = encode(extensions.gen_random_bytes(24), 'hex') where name = 'starters_write';
