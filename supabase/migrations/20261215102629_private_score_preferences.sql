create table public.score_preferences (
  owner_id uuid not null references auth.users(id) on delete cascade,
  piece_key text not null check (length(piece_key) between 1 and 512),
  speed smallint check (speed between 1 and 60),
  navigation jsonb check (
    jsonb_typeof(navigation) = 'object' and
    octet_length(navigation::text) <= 524288
  ),
  primary key (owner_id, piece_key)
);

alter table public.score_preferences enable row level security;
alter table public.score_preferences force row level security;
revoke all on public.score_preferences from public, anon, authenticated;
grant select, insert, update on public.score_preferences to authenticated;

create policy "Read own score preferences" on public.score_preferences
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "Insert own score preferences" on public.score_preferences
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Update own score preferences" on public.score_preferences
  for update to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
