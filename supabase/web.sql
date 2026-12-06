-- ChapterBox website (the Next.js app in /web): your study data in your own Supabase project.
-- Run this once in the same Supabase project as 👥 Friends (SQL Editor → New query → paste → Run). Safe to run again.
--
-- Each signed-in person gets one row: their whole ChapterBox data, in the same JSON as a backup file.
-- Only that person can read or change it (Row Level Security). "version" goes up by one on every save, so two devices
-- saving at once can't overwrite each other: the second one is told, brings the other's changes in, and saves again.

create table if not exists public.stores (
  user_id    uuid primary key references auth.users on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  version    bigint not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.stores enable row level security;

drop policy if exists "read mine" on public.stores;
create policy "read mine" on public.stores for select to authenticated using (user_id = auth.uid());

-- Saving goes through this function only: it saves when nobody else saved since you loaded (p_version), and returns the
-- new version. When someone did, it returns -1 and saves nothing.
create or replace function public.save_store(p_data jsonb, p_version bigint) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if auth.uid() is null then raise exception 'Log in first'; end if;
  if pg_column_size(p_data) > 20000000 then raise exception 'That is too much data to save (over 20 MB)'; end if;
  insert into stores (user_id, data, version) values (auth.uid(), '{}'::jsonb, 0) on conflict (user_id) do nothing;
  update stores set data = p_data, version = version + 1, updated_at = now()
    where user_id = auth.uid() and version = p_version
    returning version into v;
  return coalesce(v, -1);
end $$;

revoke all on function public.save_store(jsonb, bigint) from public, anon;
grant execute on function public.save_store(jsonb, bigint) to authenticated;

grant select on public.stores to authenticated;
revoke all on public.stores from anon;
