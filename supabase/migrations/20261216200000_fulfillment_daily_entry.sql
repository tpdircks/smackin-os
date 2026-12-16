-- E-Commerce Daily Report boxes on fulfillment_daily, and batch reasons on open no-scan labels.
-- Additive and nullable. Safe to run once. Does not rewrite existing notes.
-- Apply before merge if the floor should store the boxes; the app still saves notes if these columns are absent.
--
-- fulfillment_daily keeps the grants it already has (anon and authenticated write the daily row).
-- ecom_noscan_labels stays signed-in only. Anon cannot read or write floor_reason / floor_expected_ship.

alter table public.fulfillment_daily
  add column if not exists labels_start integer,
  add column if not exists labels_received integer,
  add column if not exists labels_processed integer,
  add column if not exists labels_left integer,
  add column if not exists employees integer,
  add column if not exists pallets jsonb,
  add column if not exists calendar_pending jsonb,
  add column if not exists pending_batches jsonb,
  add column if not exists in_building_count integer;

comment on column public.fulfillment_daily.labels_start is 'Starting labels. Prefilled from the previous day Labels remaining.';
comment on column public.fulfillment_daily.labels_received is 'New labels received.';
comment on column public.fulfillment_daily.labels_processed is 'Labels processed.';
comment on column public.fulfillment_daily.labels_left is 'Labels remaining. Start + received - processed, unless the floor edits it.';
comment on column public.fulfillment_daily.employees is 'Employees on the e-commerce daily report.';
comment on column public.fulfillment_daily.pallets is 'Pallets shipped in Jesus''s order: {"G":2,"DHL":3,"UPS":1,"labels":{"G":40}}. USPS and Other use the same keys. Null means not entered.';
comment on column public.fulfillment_daily.calendar_pending is 'Calendars pending: {"12-Day Calendar":24,"24-Day Calendar":62,"Calendar Mix":23,"total":109}.';
comment on column public.fulfillment_daily.pending_batches is 'On-hold rows: [{batch,qty,reason,flavor,note,expected_ship}]. reason is a short code (shortage, out, address, cancelled, pickup, calendar, reprint, other).';
comment on column public.fulfillment_daily.in_building_count is 'Packages in building (Lenny''s count).';

grant select (
  labels_start, labels_received, labels_processed, labels_left, employees,
  pallets, calendar_pending, pending_batches, in_building_count
) on public.fulfillment_daily to anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'erp_reader') then
    execute 'grant select (labels_start, labels_received, labels_processed, labels_left, employees, pallets, calendar_pending, pending_batches, in_building_count) on public.fulfillment_daily to erp_reader';
  end if;
end $$;

grant insert (
  labels_start, labels_received, labels_processed, labels_left, employees,
  pallets, calendar_pending, pending_batches, in_building_count
) on public.fulfillment_daily to anon, authenticated;

grant update (
  labels_start, labels_received, labels_processed, labels_left, employees,
  pallets, calendar_pending, pending_batches, in_building_count
) on public.fulfillment_daily to anon, authenticated;

grant select (
  labels_start, labels_received, labels_processed, labels_left, employees,
  pallets, calendar_pending, pending_batches, in_building_count
), insert (
  labels_start, labels_received, labels_processed, labels_left, employees,
  pallets, calendar_pending, pending_batches, in_building_count
), update (
  labels_start, labels_received, labels_processed, labels_left, employees,
  pallets, calendar_pending, pending_batches, in_building_count
) on public.fulfillment_daily to service_role;

alter table public.ecom_noscan_labels
  add column if not exists floor_reason text,
  add column if not exists floor_expected_ship date;

comment on column public.ecom_noscan_labels.floor_reason is 'Reason set from the daily report for the whole batch. His wording, not a per-label note.';
comment on column public.ecom_noscan_labels.floor_expected_ship is 'Expected ship date set from the daily report for the whole batch.';

comment on table public.ecom_noscan_labels is
  'ShipStation labels printed before the run date with no carrier scan (no_scan) or not scan-checkable (not_checkable). One row per shipment_id. Loader owns every column except floor_*. Floor staff own floor_status and floor_note per label, and floor_reason plus floor_expected_ship by batch from the daily report.';

-- Stamp who/when when a batch reason or expected ship changes, same as a floor status edit.
create or replace function os_private.ecom_noscan_floor_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.floor_status is distinct from old.floor_status
     or new.floor_note is distinct from old.floor_note
     or new.floor_reason is distinct from old.floor_reason
     or new.floor_expected_ship is distinct from old.floor_expected_ship then
    new.floor_updated_by := coalesce(nullif(auth.email(), ''), current_user);
    new.floor_updated_at := now();
  end if;
  return new;
end;
$$;

comment on policy ecom_noscan_labels_floor_update on public.ecom_noscan_labels is
  'Signed-in floor edits. Column grants allow floor_status, floor_note, floor_reason, and floor_expected_ship. Anon has no privilege on this table.';

grant update (floor_reason, floor_expected_ship) on public.ecom_noscan_labels to authenticated;
grant select (floor_reason, floor_expected_ship) on public.ecom_noscan_labels to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'erp_reader') then
    execute 'grant select (floor_reason, floor_expected_ship) on public.ecom_noscan_labels to erp_reader';
  end if;
end $$;

-- select l.* was frozen when the view was created, so new columns stay invisible until the view is rebuilt.
-- days_old stays last. Replacing in place would insert the new columns before it and fail.
drop view if exists public.ecom_noscan_open;
create view public.ecom_noscan_open with (security_invoker = true) as
select l.*,
       ((now() at time zone 'America/Denver')::date - l.label_date) as days_old
from public.ecom_noscan_labels l
where l.cleared_on is null;

revoke all on public.ecom_noscan_open from public, anon, authenticated;
grant select on public.ecom_noscan_open to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'erp_reader') then
    execute 'grant select on public.ecom_noscan_open to erp_reader';
  end if;
end $$;

create index if not exists ecom_noscan_labels_open_batch_idx
  on public.ecom_noscan_labels (batch)
  where cleared_on is null and batch is not null;

notify pgrst, 'reload schema';

do $$
begin
  if not has_column_privilege('authenticated', 'public.fulfillment_daily', 'labels_start', 'UPDATE') then
    raise exception 'authenticated cannot update fulfillment_daily.labels_start';
  end if;
  if not has_column_privilege('anon', 'public.fulfillment_daily', 'labels_left', 'UPDATE') then
    raise exception 'anon cannot update fulfillment_daily.labels_left';
  end if;
  if exists (select 1 from pg_roles where rolname = 'erp_reader')
     and has_column_privilege('erp_reader', 'public.fulfillment_daily', 'labels_start', 'UPDATE') then
    raise exception 'erp_reader can update fulfillment_daily.labels_start';
  end if;
  if not has_column_privilege('authenticated', 'public.ecom_noscan_labels', 'floor_reason', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.ecom_noscan_labels', 'floor_expected_ship', 'UPDATE') then
    raise exception 'authenticated cannot update floor reason columns';
  end if;
  if has_column_privilege('anon', 'public.ecom_noscan_labels', 'floor_reason', 'SELECT')
     or has_column_privilege('anon', 'public.ecom_noscan_labels', 'floor_reason', 'UPDATE')
     or has_column_privilege('anon', 'public.ecom_noscan_labels', 'floor_expected_ship', 'SELECT')
     or has_column_privilege('anon', 'public.ecom_noscan_labels', 'floor_expected_ship', 'UPDATE') then
    raise exception 'anon can touch floor reason columns';
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.ecom_noscan_labels'::regclass and tgname = 'ecom_noscan_floor_stamp'
  ) then
    raise exception 'ecom_noscan_floor_stamp trigger missing';
  end if;
end $$;
