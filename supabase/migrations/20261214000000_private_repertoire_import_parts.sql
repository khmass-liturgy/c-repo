create table public.repertoire_score_imports (
 owner_id uuid not null references auth.users(id) on delete cascade,
 file_id uuid not null, part integer not null check(part>=0), data text not null check(length(data)<=393216),
 primary key(owner_id,file_id,part)
);
alter table public.repertoire_score_imports enable row level security;
revoke all on public.repertoire_score_imports from public,anon,authenticated;
grant select on public.repertoire_score_imports to authenticated;
create policy "Owners read their recovered scores" on public.repertoire_score_imports for select to authenticated using(owner_id=(select auth.uid()));
