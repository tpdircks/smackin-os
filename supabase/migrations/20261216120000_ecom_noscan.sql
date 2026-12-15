-- ecom_noscan: daily e-commerce "no-scan" report in Smackin OS.
-- Already applied on 2026-12-15 as migration ecom_noscan.
-- This file records that DDL. Do not apply it again.
--
-- What it holds: one row per ShipStation label that was printed before today and has no carrier scan
-- (or cannot be checked by script: UPS/USPS), plus one summary row per daily run.
-- The report is computed on the box (DHL WebTrack + earlier browser lookups); the OS cannot compute scan
-- status from shipping_log, so these tables store the result, they do not duplicate shipping_log's job.
--
-- Differences from the PA's proposal (see README.md "Problems found"):
--   * labels is ONE ROW PER shipment_id (current open set), not one row per run_date x shipment_id.
--     Floor status/note therefore live on the row and carry forward by construction; no copy step.
--   * days_old / biz_days_old are not stored (they change every day, would rewrite every row daily).
--   * scan_status values match the data file ('no_scan', 'not_checkable'), service and run-level
--     per-group "unchecked" columns are dropped, order_id/ship_by kept.
--   * RLS is signed-in only (no anon) because the rows carry customer names and cities and the anon key
--     is public in config.js. Same precedent as dollar_tree_finished_goods.
--   * Floor staff can change only floor_status and floor_note (column-level grant).
--
-- Existing event triggers add erp_reader_select and the audit_log_row trigger on CREATE TABLE.

create table if not exists public.ecom_noscan_runs (
  run_date            date primary key,                 -- Mountain date of the run
  run_at              timestamptz not null,
  lookback_days       int not null default 45,
  labels_read         int,
  labels_before_today int,
  noscan_walmart      int not null default 0,
  noscan_amazon       int not null default 0,
  noscan_other        int not null default 0,
  uncheckable_walmart int not null default 0,
  uncheckable_amazon  int not null default 0,
  uncheckable_other   int not null default 0,
  new_labels          int not null default 0,           -- first seen this run
  cleared_labels      int not null default 0,           -- left the report this run
  summary             jsonb not null default '{}'::jsonb, -- unlabeled orders, TikTok due, source note, etc.
  loaded_at           timestamptz not null default now()
);

create table if not exists public.ecom_noscan_labels (
  shipment_id          bigint primary key,              -- ShipStation shipmentId (same id as the [[SHIPSYNC:shipstation:shipment:<id>]] marker in shipping_log.notes)
  order_id             bigint,
  order_number         text not null,                   -- matches shipping_log.recipient for ShipStation rows
  marketplace_order_id text,                            -- Amazon 111-... / Walmart PO
  channel              text not null,
  channel_group        text not null check (channel_group in ('walmart', 'amazon', 'other')),
  label_date           date not null,
  ship_by_date         date,
  carrier              text,
  tracking_number      text,
  batch                text,
  ship_to_name         text,
  ship_to_city         text,
  ship_to_state        text,
  scan_status          text not null check (scan_status in ('no_scan', 'not_checkable')),
  scan_detail          text,
  first_seen_run_date  date not null,                   -- set on insert, never rewritten by the loader
  cleared_on           date,                            -- null = still on the report
  cleared_reason       text check (cleared_reason in ('scanned_or_gone', 'aged_out')),
  floor_status         text not null default 'open'
                         check (floor_status in ('open', 'in_building', 'shipped', 'trace_requested', 'reship', 'resolved')),
  floor_note           text,
  floor_updated_by     text,
  floor_updated_at     timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index if not exists ecom_noscan_labels_open_idx
  on public.ecom_noscan_labels (channel_group, label_date) where cleared_on is null;

comment on table public.ecom_noscan_runs is
  'One row per daily no-scan run (Mountain date). Counts for the trend strip. Loaded by load_noscan.py.';
comment on table public.ecom_noscan_labels is
  'ShipStation labels printed before the run date with no carrier scan (no_scan) or not scan-checkable (not_checkable). One row per shipment_id. Loader owns every column except floor_*; floor staff own floor_status and floor_note.';

-- Stamp who/when on a floor edit from the signed-in account, so it cannot be typed over.
create or replace function os_private.ecom_noscan_floor_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.floor_status is distinct from old.floor_status or new.floor_note is distinct from old.floor_note then
    new.floor_updated_by := coalesce(nullif(auth.email(), ''), current_user);
    new.floor_updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists ecom_noscan_floor_stamp on public.ecom_noscan_labels;
create trigger ecom_noscan_floor_stamp before update on public.ecom_noscan_labels
  for each row execute function os_private.ecom_noscan_floor_stamp();

drop trigger if exists set_updated_at on public.ecom_noscan_labels;
create trigger set_updated_at before insert or update on public.ecom_noscan_labels
  for each row execute function os_private.set_updated_at();

-- RLS: signed-in only. The loader writes as postgres / service_role (bypasses RLS).
alter table public.ecom_noscan_runs   enable row level security;
alter table public.ecom_noscan_labels enable row level security;

drop policy if exists ecom_noscan_runs_read on public.ecom_noscan_runs;
create policy ecom_noscan_runs_read on public.ecom_noscan_runs for select to authenticated using (true);

drop policy if exists ecom_noscan_labels_read on public.ecom_noscan_labels;
create policy ecom_noscan_labels_read on public.ecom_noscan_labels for select to authenticated using (true);

drop policy if exists ecom_noscan_labels_floor_update on public.ecom_noscan_labels;
create policy ecom_noscan_labels_floor_update on public.ecom_noscan_labels for update to authenticated using (true) with check (true);

-- New public tables get ALL for anon/authenticated by default in Supabase; take it back, then grant the minimum.
revoke all on table public.ecom_noscan_runs   from anon, authenticated;
revoke all on table public.ecom_noscan_labels from anon, authenticated;
grant select on public.ecom_noscan_runs   to authenticated;
grant select on public.ecom_noscan_labels to authenticated;
grant update (floor_status, floor_note) on public.ecom_noscan_labels to authenticated;
grant select, insert, update, delete on public.ecom_noscan_runs, public.ecom_noscan_labels to service_role;

-- Open set for the OS tab and for the PA's email. security_invoker keeps RLS in force.
create or replace view public.ecom_noscan_open with (security_invoker = true) as
select l.*,
       ((now() at time zone 'America/Denver')::date - l.label_date) as days_old
from public.ecom_noscan_labels l
where l.cleared_on is null;

revoke all on public.ecom_noscan_open from anon, authenticated;
grant select on public.ecom_noscan_open to authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'erp_reader') then
    execute 'grant select on public.ecom_noscan_open to erp_reader';
  end if;
end $$;

notify pgrst, 'reload schema';

-- Self-check: fails the whole script if anon can touch these, or erp_reader can write.
do $$
declare bad int;
begin
  select count(*) into bad from information_schema.role_table_grants
   where table_schema = 'public' and table_name like 'ecom\_noscan%'
     and ((grantee = 'anon') or (grantee = 'erp_reader' and privilege_type <> 'SELECT'));
  if bad <> 0 then raise exception 'ecom_noscan grants wrong: % bad grants', bad; end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.ecom_noscan_labels'::regclass and tgname = 'audit_log_row') then
    raise exception 'audit_log_row trigger missing on ecom_noscan_labels';
  end if;
  if not exists (select 1 from pg_policy p join pg_roles g on g.oid = any (p.polroles)
                  where p.polrelid = 'public.ecom_noscan_labels'::regclass and g.rolname = 'erp_reader') then
    raise exception 'erp_reader_select missing on ecom_noscan_labels';
  end if;
end $$;

-- ROLLBACK (nothing else in the OS depends on these):
--   drop view if exists public.ecom_noscan_open;
--   drop table if exists public.ecom_noscan_labels;
--   drop table if exists public.ecom_noscan_runs;
--   drop function if exists os_private.ecom_noscan_floor_stamp();
