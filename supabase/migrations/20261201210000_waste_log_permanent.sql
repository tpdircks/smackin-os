-- v332 waste_log permanence (2026-12-01). Only touches public.waste_log (0 rows when applied).
-- 1. No hard deletes by anyone: DELETE and TRUNCATE are revoked from the API roles and
--    blocked by triggers for every role. A mistake is VOIDED with a reason instead.
-- 2. Edits stay allowed; every change is kept in public.audit_log by the existing
--    audit_log_row trigger (old row, new row, changed columns, login email, time).
-- 3. Void columns; voided rows are frozen. id and created_at cannot change; updated_at is
--    set by the database.
-- 4. Film is counted in bags (Brian, 12/1): seed and seasoning in lb, film and finished bags in bags.
-- 5. The "No waste" auto-clean no longer deletes: it voids the old No waste row.

alter table public.waste_log add column if not exists voided_at timestamptz;
alter table public.waste_log add column if not exists voided_by text;
alter table public.waste_log add column if not exists void_reason text;

alter table public.waste_log drop constraint if exists waste_log_void_chk;
alter table public.waste_log add constraint waste_log_void_chk check (
  (voided_at is null and voided_by is null and void_reason is null)
  or (voided_at is not null and length(btrim(coalesce(voided_by, ''))) > 0 and length(btrim(coalesce(void_reason, ''))) > 0)
);

alter table public.waste_log drop constraint if exists waste_log_unit_lock_chk;
alter table public.waste_log add constraint waste_log_unit_lock_chk check (
  (waste_type in ('seed', 'seasoning', 'none') and unit = 'lb')
  or (waste_type in ('film', 'finished_bags') and unit = 'bags')
);

drop index if exists public.waste_log_one_none;
create unique index waste_log_one_none on public.waste_log (log_date, shift, line)
  where waste_type = 'none' and voided_at is null;

-- Policies: read, add, edit. No delete policy.
drop policy if exists waste_log_all on public.waste_log;
drop policy if exists waste_log_select on public.waste_log;
drop policy if exists waste_log_insert on public.waste_log;
drop policy if exists waste_log_update on public.waste_log;
create policy waste_log_select on public.waste_log for select using (true);
create policy waste_log_insert on public.waste_log for insert with check (true);
create policy waste_log_update on public.waste_log for update using (true) with check (true);
revoke delete, truncate on public.waste_log from anon, authenticated, service_role;

create or replace function public.waste_log_block_delete()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'WASTE_PERMANENT: waste log rows are permanent. Void the row with a reason instead.' using errcode = 'P0001';
end $$;

drop trigger if exists waste_log_no_delete on public.waste_log;
create trigger waste_log_no_delete before delete on public.waste_log
  for each row execute function public.waste_log_block_delete();
drop trigger if exists waste_log_no_truncate on public.waste_log;
create trigger waste_log_no_truncate before truncate on public.waste_log
  for each statement execute function public.waste_log_block_delete();

create or replace function public.waste_log_none_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.voided_at is not null then
      raise exception 'WASTE_VOID_NEW: a new row cannot start voided' using errcode = 'P0001';
    end if;
  else
    new.id := old.id;
    new.created_at := old.created_at;
    if old.voided_at is not null then
      raise exception 'WASTE_VOIDED: a voided row cannot be changed' using errcode = 'P0001';
    end if;
  end if;
  new.updated_at := now();
  if new.voided_at is not null then
    new.voided_at := now();
    return new;
  end if;
  if new.waste_type = 'none' then
    if exists (select 1 from public.waste_log w
               where w.log_date = new.log_date and w.shift = new.shift and w.line = new.line
                 and w.waste_type <> 'none' and w.voided_at is null and w.id <> new.id) then
      raise exception 'WASTE_EXISTS: this shift and line already has waste logged' using errcode = 'P0001';
    end if;
  else
    update public.waste_log w
       set voided_at = now(), voided_by = 'system',
           void_reason = 'Replaced: waste was logged for this shift and line'
     where w.log_date = new.log_date and w.shift = new.shift and w.line = new.line
       and w.waste_type = 'none' and w.voided_at is null and w.id <> new.id;
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';
