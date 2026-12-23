-- Keep view settings independent of tempo and repeat navigation.
alter table public.score_preferences
  add column zoom_percent smallint check (zoom_percent between 75 and 250 and zoom_percent % 25 = 0),
  add column high_contrast boolean;
