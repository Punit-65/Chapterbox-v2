-- ChapterBox 👤 guests: run this once in your Supabase project (SQL Editor → New query → paste → Run), after setup.sql.
-- Safe to run again, and it changes no one's data: it only adds rules and replaces two functions.
--
-- "Continue as guest" uses Supabase's anonymous sign-ins (Authentication → Sign In / Providers → Allow anonymous
-- sign-ins). A guest is a real row in auth.users with is_anonymous = true, so guests keep their courses and progress
-- in the same `stores` table as everyone else. Turn on "Allow manual linking" there too: that is what lets a guest
-- press "Save my progress with Google" later and keep everything (same user id, is_anonymous becomes false).
--
-- Guests can't use 👥 Friends: the rules below keep them out of profiles, daily, groups and members, and the two
-- functions that make or join a group refuse them. Everything else works the same as for a Google account.
--
-- Counting people:
--   select count(*) filter (where not is_anonymous) as accounts, count(*) filter (where is_anonymous) as guests
--   from auth.users;

-- the sign-in is a guest's (an anonymous sign-in): read from the sign-in token, false when it says nothing
create or replace function public.is_guest() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;
revoke all on function public.is_guest() from public, anon;
grant execute on function public.is_guest() to authenticated;

-- restrictive: added on top of the rules in setup.sql (an AND), so a guest gets nothing from these tables
do $$
declare t text;
begin
  foreach t in array array['profiles', 'daily', 'groups', 'members'] loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'accounts only') then
      execute format('create policy "accounts only" on public.%I as restrictive for all to authenticated using (not public.is_guest()) with check (not public.is_guest())', t);
    end if;
  end loop;
end $$;

-- make a group (you are its owner and first member)
create or replace function public.create_group(p_name text, p_about text default '', p_goal integer default 0) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Log in first'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'Sign in with Google to use Friends'; end if;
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
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'Sign in with Google to use Friends'; end if;
  select * into g from groups where code = upper(trim(p_code));
  if g.id is null then raise exception 'No group with that code'; end if;
  if (select count(*) from members where group_id = g.id) >= 50 then raise exception 'That group is full (50 people)'; end if;
  if (select count(*) from members where user_id = auth.uid()) >= 20 then raise exception 'You are in 20 groups already'; end if;
  insert into members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g;
end $$;

revoke all on function public.create_group(text, text, integer), public.join_group(text) from public, anon;
grant execute on function public.create_group(text, text, integer), public.join_group(text) to authenticated;
