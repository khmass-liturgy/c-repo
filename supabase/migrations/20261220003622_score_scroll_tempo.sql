-- Preserve legacy speed (pixels per second at 60 BPM) and repeat navigation.
alter table public.score_preferences
  add column bpm smallint check (bpm between 30 and 240),
  add column beats_per_page smallint check (beats_per_page between 1 and 2000);
