-- Imported scores can retain a filename instead of score.pdf. Permit one safe filename only.
alter table public.khcg_score_grants drop constraint library_path,
  add constraint library_path check (split_part(score_path,'/',1)=owner_id::text and score_path ~ '^[0-9a-f-]{36}/library/[0-9a-f-]{36}/[^/%?#\\[:cntrl:]]+\.(pdf|png|jpg|webp)$');
alter table public.score_shares drop constraint score_shares_score_path_format,
  add constraint score_shares_score_path_format check (split_part(score_path,'/',1)=owner_id::text and score_path ~ '^[0-9a-f-]{36}/library/[0-9a-f-]{36}/[^/%?#\\[:cntrl:]]+\.(pdf|png|jpg|webp)$');

create or replace function public.issue_private_score_share(
  p_owner_id uuid,
  p_score_path text,
  p_token_hash text
)
returns table (id uuid, created_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_owner_id is null then
    raise exception 'Owner is required' using errcode = '22023';
  end if;
  if p_score_path !~ '^[0-9a-f-]{36}/library/[0-9a-f-]{36}/[^/%?#\\[:cntrl:]]+\.(pdf|png|jpg|webp)$'
     or split_part(p_score_path, '/', 1) <> p_owner_id::text then
    raise exception 'Score file does not belong to the owner' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid share token hash' using errcode = '22023';
  end if;

  update public.score_shares as existing
    set revoked_at = now()
    where existing.owner_id = p_owner_id
      and existing.score_path = p_score_path
      and existing.revoked_at is null;

  return query
    insert into public.score_shares as created (owner_id, score_path, token_hash)
    values (p_owner_id, p_score_path, p_token_hash)
    returning created.id, created.created_at;
end;
$$;

revoke all on function public.issue_private_score_share(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.issue_private_score_share(uuid, text, text) to service_role;
