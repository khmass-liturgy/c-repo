create table public.score_shares (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  score_path text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint score_shares_token_hash_format check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint score_shares_score_path_format check (
    score_path ~ '^[0-9a-f-]{36}/library/[0-9a-f-]{36}/score\.(pdf|jpg|png|webp)$'
    and split_part(score_path, '/', 1) = owner_id::text
  )
);

comment on table public.score_shares is
  'Revocable bearer links for private score files. Only SHA-256 token hashes are stored.';

create unique index score_shares_one_active_link_per_file
  on public.score_shares (owner_id, score_path)
  where revoked_at is null;

alter table public.score_shares enable row level security;
alter table public.score_shares force row level security;

revoke all on table public.score_shares from public, anon, authenticated;
grant select (id, owner_id, score_path, created_at, revoked_at) on public.score_shares to authenticated;
grant update (revoked_at) on public.score_shares to authenticated;

create policy "Owners can view their score share status"
  on public.score_shares for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy "Owners can revoke their score share links"
  on public.score_shares for update to authenticated
  using ((select auth.uid()) = owner_id and revoked_at is null)
  with check ((select auth.uid()) = owner_id);

create or replace function public.replace_private_score_share(p_score_path text, p_token_hash text)
returns table (id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid := auth.uid();
begin
  if v_owner_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_score_path !~ '^[0-9a-f-]{36}/library/[0-9a-f-]{36}/score\.(pdf|jpg|png|webp)$'
     or split_part(p_score_path, '/', 1) <> v_owner_id::text then
    raise exception 'Score file is not owned by the current user' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid share token hash' using errcode = '22023';
  end if;

  update public.score_shares as existing
    set revoked_at = now()
    where existing.owner_id = v_owner_id
      and existing.score_path = p_score_path
      and existing.revoked_at is null;

  return query
    insert into public.score_shares as created (owner_id, score_path, token_hash)
    values (v_owner_id, p_score_path, p_token_hash)
    returning created.id, created.created_at;
end;
$$;

revoke all on function public.replace_private_score_share(text, text) from public, anon, authenticated;
grant execute on function public.replace_private_score_share(text, text) to authenticated;

