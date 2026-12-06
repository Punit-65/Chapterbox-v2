-- ChapterBox website: 📎 the PDFs and pictures you keep with your study material (📖 Self study → My material).
-- Run this once in the same Supabase project as web.sql (SQL Editor → New query → paste → Run). Safe to run again,
-- and it changes nothing else: it only adds a private storage bucket, its rules and one small function.
--
-- Files go to the bucket "materials", in a folder named after your user id. Only you can see, add or delete the files
-- in your folder (the rules below). Your study data only lists them (name, type, size); backups don't contain them.
--
-- Room: 25 MB a file, 100 MB for each account, and 800 MB for everyone together, so the free Supabase plan (1 GB of
-- files) is never pushed over. To change the last two, change the numbers in materials_room() and run this again.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('materials', 'materials', false, 26214400,  -- 25 MB a file
        array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Is there room for one more file? Counts what is already there: yours, and everyone's (which you can't see yourself,
-- so this runs as the owner). It says only yes or no.
create or replace function public.materials_room() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint) filter (where split_part(o.name, '/', 1) = auth.uid()::text), 0) < 100 * 1024 * 1024
     and coalesce(sum((o.metadata ->> 'size')::bigint), 0) < 800 * 1024 * 1024
  from storage.objects o
  where o.bucket_id = 'materials'
$$;
revoke all on function public.materials_room() from public, anon;
grant execute on function public.materials_room() to authenticated;

do $$
begin
  -- see your own files
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'materials: see mine') then
    alter policy "materials: see mine" on storage.objects
      using (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
  else
    create policy "materials: see mine" on storage.objects for select to authenticated
      using (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
  end if;
  -- add files to your own folder, while there is room
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'materials: add mine') then
    alter policy "materials: add mine" on storage.objects
      with check (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text and public.materials_room());
  else
    create policy "materials: add mine" on storage.objects for insert to authenticated
      with check (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text and public.materials_room());
  end if;
  -- delete your own files
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'materials: delete mine') then
    alter policy "materials: delete mine" on storage.objects
      using (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
  else
    create policy "materials: delete mine" on storage.objects for delete to authenticated
      using (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
  end if;
end $$;
