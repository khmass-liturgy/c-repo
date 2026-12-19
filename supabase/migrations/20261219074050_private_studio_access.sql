-- A private studio is provisioned once by its operator, never by a browser.
create table public.studio_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  resources jsonb not null default '{}'::jsonb
);
create unique index studio_single_owner on public.studio_access ((true));
alter table public.studio_access enable row level security;
revoke all on public.studio_access from public, anon, authenticated;
grant select on public.studio_access to authenticated;
create policy "Read own studio access" on public.studio_access for select to authenticated
  using (user_id = (select auth.uid()));

-- Only adopt an existing, unambiguous single-user installation.
do $$
begin
  if (select count(*) from public.practice_documents) = 1
     and (select count(*) from auth.users) = 1 then
    insert into public.studio_access(user_id) select user_id from public.practice_documents;
  elsif exists (select 1 from public.practice_documents) then
    raise exception 'Verify the studio owner before migrating a multi-user installation';
  end if;
end $$;

-- These restrictions intersect the existing per-user policies.
do $$
declare t text;
begin
  foreach t in array array['practice_documents','score_preferences','repertoire_score_imports','score_shares'] loop
    execute format('create policy studio_owner_only on public.%I as restrictive for all to authenticated
      using (exists (select 1 from public.studio_access a where a.user_id = (select auth.uid())))
      with check (exists (select 1 from public.studio_access a where a.user_id = (select auth.uid())))',t);
  end loop;
end $$;
create policy studio_scores_owner_only on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'scores' or exists (select 1 from public.studio_access a where a.user_id = (select auth.uid())))
  with check (bucket_id <> 'scores' or exists (select 1 from public.studio_access a where a.user_id = (select auth.uid())));

-- Also constrain new links issued through the service role.
alter table public.score_shares add constraint studio_share_owner
  foreign key (owner_id) references public.studio_access(user_id);

create table public.khcg_score_grants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studio_access(user_id) on delete cascade,
  score_path text not null unique,
  constraint library_path check (split_part(score_path,'/',1) = owner_id::text and
    score_path ~ '^[0-9a-f-]{36}/library/[0-9a-f-]{36}/score\.(pdf|jpg|png|webp)$')
);
-- Firebase sign-in alone does not prove membership. Approval is by immutable UID.
create table public.khcg_studio_members (
  owner_id uuid not null references public.studio_access(user_id),
  member_uid text primary key check (length(member_uid) between 1 and 128),
  email text not null,
  verified boolean not null,
  approved boolean not null default false
);
alter table public.khcg_score_grants enable row level security;
alter table public.khcg_studio_members enable row level security;
revoke all on public.khcg_score_grants,public.khcg_studio_members from public,anon,authenticated,service_role;
grant select,insert(owner_id,score_path),delete on public.khcg_score_grants to authenticated;
grant select,update(approved) on public.khcg_studio_members to authenticated;
grant select on public.khcg_score_grants to service_role;
grant select,insert(owner_id,member_uid,email,verified) on public.khcg_studio_members to service_role;
create policy "Manage single KHCG scores" on public.khcg_score_grants for all to authenticated
  using (owner_id = (select auth.uid()) and exists (select 1 from public.studio_access a where a.user_id = (select auth.uid())))
  with check (owner_id = (select auth.uid()) and exists (select 1 from public.studio_access a where a.user_id = (select auth.uid())));
create policy "Owner can review KHCG requests" on public.khcg_studio_members for select to authenticated
  using (owner_id = (select auth.uid()) and owner_id in (select user_id from public.studio_access));
create policy "Only the studio owner can change approval" on public.khcg_studio_members for update to authenticated
  using (owner_id = (select auth.uid()) and owner_id in (select user_id from public.studio_access))
  with check (owner_id = (select auth.uid()) and owner_id in (select user_id from public.studio_access));
