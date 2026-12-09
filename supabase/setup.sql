-- ChapterBox 👥 Study groups: run this once in your Supabase project (SQL Editor → New query → paste → Run).
-- Safe to run again: it only adds what is missing and replaces the functions and rules.
--
-- What's stored: your name, a short status line, today's study time, your daily goal, your streak, when a timer you
-- are running started, and one number per day (seconds studied). Never your courses, notes or anything else.
-- Who can see it: only you and the people in groups you joined (Row Level Security, below).

-- ---------- tables ----------
create table if not exists public.profiles (
  id         uuid primary key references auth.users on delete cascade,
  name       text not null check (char_length(name) between 1 and 30),
  status     text not null default '' check (char_length(status) <= 80),
  tz         text not null default 'Asia/Kolkata' check (char_length(tz) <= 64),
  day        date,                                    -- the day "today" belongs to, in their time zone
  today      integer not null default 0 check (today between 0 and 86400),
  goal       integer not null default 0 check (goal between 0 and 86400),
  streak     integer not null default 0 check (streak between 0 and 100000),
  since      timestamptz,                             -- a timer is running since then (null: not studying)
  updated_at timestamptz not null default now()
);

create table if not exists public.daily (
  user_id uuid not null references auth.users on delete cascade,
  day     date not null,
  secs    integer not null default 0 check (secs between 0 and 86400),
  primary key (user_id, day)
);

create table if not exists public.groups (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 40),
  about      text not null default '' check (char_length(about) <= 200),
  code       text not null unique default upper(substr(md5(gen_random_uuid()::text), 1, 8)),
  owner      uuid not null references auth.users on delete cascade,
  goal       integer not null default 0 check (goal between 0 and 86400),
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  group_id  uuid not null references public.groups on delete cascade,
  user_id   uuid not null references auth.users on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists members_user on public.members (user_id);

-- ---------- helpers (they look past the rules below, so the rules don't loop) ----------
create or replace function public.my_groups() returns setof uuid
language sql stable security definer set search_path = public as $$
  select group_id from members where user_id = auth.uid()
$$;

create or replace function public.shares_group(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select other = auth.uid() or exists (
    select 1 from members a join members b on a.group_id = b.group_id
    where a.user_id = auth.uid() and b.user_id = other)
$$;

-- make a group (you are its owner and first member)
create or replace function public.create_group(p_name text, p_about text default '', p_goal integer default 0) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Log in first'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'Sign in with Google to use Friends'; end if; -- guests (supabase/guests.sql)
  if (select count(*) from groups where owner = auth.uid()) >= 10 then raise exception 'You can own at most 10 groups'; end if;
  insert into groups (name, about, goal, owner) values (trim(p_name), coalesce(trim(p_about), ''), coalesce(p_goal, 0), auth.uid()) returning * into g;
  insert into members (group_id, user_id) values (g.id, auth.uid());
  return g;
end $$;

-- join a group with its invite code
create or replace function public.join_group(p_code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Log in first'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'Sign in with Google to use Friends'; end if; -- guests (supabase/guests.sql)
  select * into g from groups where code = upper(trim(p_code));
  if g.id is null then raise exception 'No group with that code'; end if;
  if (select count(*) from members where group_id = g.id) >= 50 then raise exception 'That group is full (50 people)'; end if;
  if (select count(*) from members where user_id = auth.uid()) >= 20 then raise exception 'You are in 20 groups already'; end if;
  insert into members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g;
end $$;

revoke all on function public.my_groups(), public.shares_group(uuid), public.create_group(text, text, integer), public.join_group(text) from public, anon;
grant execute on function public.my_groups(), public.shares_group(uuid), public.create_group(text, text, integer), public.join_group(text) to authenticated;

-- what an invite link shows before you join: the group's name and about, whose it is and how many are in it (anyone
-- with the code can see this much, nothing else; codes are 8 random letters and numbers)
create or replace function public.group_preview(p_code text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('name', g.name, 'about', g.about, 'owner', coalesce(p.name, ''),
                           'members', (select count(*) from members m where m.group_id = g.id))
  from groups g left join profiles p on p.id = g.owner
  where g.code = upper(trim(p_code))
$$;
revoke all on function public.group_preview(text) from public;
grant execute on function public.group_preview(text) to anon, authenticated;

-- ---------- who can see and change what ----------
alter table public.profiles enable row level security;
alter table public.daily    enable row level security;
alter table public.groups   enable row level security;
alter table public.members  enable row level security;

drop policy if exists "see group mates" on public.profiles;
drop policy if exists "add mine" on public.profiles;
drop policy if exists "change mine" on public.profiles;
create policy "see group mates" on public.profiles for select to authenticated using (public.shares_group(id));
create policy "add mine"        on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "change mine"     on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "see group mates" on public.daily;
drop policy if exists "add mine" on public.daily;
drop policy if exists "change mine" on public.daily;
create policy "see group mates" on public.daily for select to authenticated using (public.shares_group(user_id));
create policy "add mine"        on public.daily for insert to authenticated with check (user_id = auth.uid());
create policy "change mine"     on public.daily for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "see mine" on public.groups;
drop policy if exists "owner changes" on public.groups;
drop policy if exists "owner deletes" on public.groups;
create policy "see mine"      on public.groups for select to authenticated using (id in (select public.my_groups()));
create policy "owner changes" on public.groups for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy "owner deletes" on public.groups for delete to authenticated using (owner = auth.uid());

drop policy if exists "see my groups' members" on public.members;
drop policy if exists "leave or remove" on public.members;
create policy "see my groups' members" on public.members for select to authenticated using (group_id in (select public.my_groups()));
create policy "leave or remove" on public.members for delete to authenticated
  using (user_id = auth.uid() or group_id in (select id from public.groups where owner = auth.uid()));

grant select, insert, update on public.profiles, public.daily to authenticated;
grant select, update, delete on public.groups to authenticated;
grant select, delete on public.members to authenticated;
revoke all on public.profiles, public.daily, public.groups, public.members from anon;
