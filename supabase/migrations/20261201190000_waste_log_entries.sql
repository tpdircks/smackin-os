-- v331 waste_log tightening (2026-12-01). Only touches public.waste_log,
-- which had 0 rows when this ran. Nothing else changes.
-- 1. Repeat entries are separate rows: drop the natural-key unique, so a
--    second spill on the same shift adds a row instead of replacing the first.
-- 2. One "No waste" row per date/shift/line, and never next to real waste:
--    saving real waste removes that shift/line's "none" row; saving "none"
--    when real waste exists is refused.
-- 3. One unit per waste type: seed, seasoning and film in lb; finished bags
--    in bags; the "none" row is 0 lb.
alter table public.waste_log drop constraint if exists waste_log_natural;
alter table public.waste_log drop constraint if exists waste_log_unit_chk;
alter table public.waste_log drop constraint if exists waste_log_unit_lock_chk;
alter table public.waste_log add constraint waste_log_unit_lock_chk check (
  (waste_type in ('seed', 'seasoning', 'film', 'none') and unit = 'lb')
  or (waste_type = 'finished_bags' and unit = 'bags')
);
create unique index if not exists waste_log_one_none
  on public.waste_log (log_date, shift, line) where waste_type = 'none';

create or replace function public.waste_log_none_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.waste_type = 'none' then
    if exists (select 1 from public.waste_log w
               where w.log_date = new.log_date and w.shift = new.shift and w.line = new.line
                 and w.waste_type <> 'none' and w.id <> new.id) then
      raise exception 'WASTE_EXISTS: this shift and line already has waste logged' using errcode = 'P0001';
    end if;
  else
    delete from public.waste_log w
     where w.log_date = new.log_date and w.shift = new.shift and w.line = new.line
       and w.waste_type = 'none' and w.id <> new.id;
  end if;
  return new;
end $$;

drop trigger if exists waste_log_none_guard on public.waste_log;
create trigger waste_log_none_guard before insert or update on public.waste_log
  for each row execute function public.waste_log_none_guard();

notify pgrst, 'reload schema';
