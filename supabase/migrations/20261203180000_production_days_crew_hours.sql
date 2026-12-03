-- Optional crew and hours on the production day header (2026-12-03).
-- Applied on project otwjxqhhwljwfyqbfuxz as migration production_days_crew_hours.
-- Additive nullable columns only. Existing rows stay null. No backfill.
-- Does not change triggers, row security, grants, or any other table.
-- Individuals charts read these. Blank means not logged.

alter table public.production_days
  add column if not exists crew numeric,
  add column if not exists hours numeric;

comment on column public.production_days.crew is
  'Optional headcount on the production day. Null means not logged. Read by the fulfillment individuals charts. Not an inventory quantity.';

comment on column public.production_days.hours is
  'Optional shift hours on the production day. Null means not logged. Read by the fulfillment individuals charts. Not an inventory quantity.';
