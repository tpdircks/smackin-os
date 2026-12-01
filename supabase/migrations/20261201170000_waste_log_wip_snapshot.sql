-- Waste log and WIP snapshot (Brian, 2026-12-01).
-- The QA paper stays the source of truth. These are a same-day entry of it.
-- Applied on project otwjxqhhwljwfyqbfuxz on 2026-12-01. Kept here so the
-- schema sits with the screen (waste-wip.js).
--
-- Open RLS, same plant pattern as pmac_log, production_output, and
-- returns_log. The os_private event triggers add erp_reader_select and the
-- audit_log trigger on CREATE TABLE, so the os-viewer API can read both.
--
-- waste_log: one row per shift per line, by the shift lead at end of shift.
--   A zero row (waste_type 'none', reason 'none', quantity 0) records a shift
--   with no waste, so a blank day does not read as no waste.
--   flavor_code '' and bag_size '' mean not flavor or size specific.
-- wip_snapshot: one row per flavor / size / stage / location, by the
--   production supervisor at end of each production day.

create table if not exists public.waste_log (
  id               uuid primary key default gen_random_uuid(),
  log_date         date not null,
  shift            smallint not null,
  line             text not null,
  flavor_code      text not null default '',
  flavor_name      text not null default '',
  bag_size         text not null default '',
  waste_type       text not null,
  quantity         numeric not null,
  unit             text not null,
  reason           text not null,
  reason_note      text,
  notes            text,
  entered_by       text not null,
  entered_by_email text,
  source           text not null default 'os',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint waste_log_natural unique (log_date, shift, line, flavor_code, bag_size, waste_type, reason),
  constraint waste_log_shift_chk check (shift between 1 and 3),
  constraint waste_log_line_chk check (length(btrim(line)) > 0),
  constraint waste_log_size_chk check (bag_size in ('', '1.5 oz', '2.75 oz', '4 oz', 'other')),
  constraint waste_log_type_chk check (waste_type in ('seed', 'seasoning', 'film', 'finished_bags', 'none')),
  constraint waste_log_reason_chk check (reason in ('startup_changeover', 'seal_film_defect', 'spill', 'qa_reject', 'weight_out_of_spec', 'other', 'none')),
  constraint waste_log_unit_chk check (unit in ('lb', 'kg', 'bags', 'cases', 'rolls', 'ft', 'each')),
  constraint waste_log_qty_chk check (quantity >= 0),
  constraint waste_log_none_pair_chk check ((waste_type = 'none') = (reason = 'none')),
  constraint waste_log_none_zero_chk check (waste_type <> 'none' or quantity = 0),
  constraint waste_log_other_note_chk check (reason <> 'other' or length(btrim(coalesce(reason_note, ''))) > 0),
  constraint waste_log_by_chk check (length(btrim(entered_by)) > 0)
);

create index if not exists waste_log_date_idx on public.waste_log (log_date desc);

comment on table public.waste_log is
  'Same-day entry of the QA paper waste log. One row per shift per line (and flavor/size/type/reason). Zero row = waste_type none, reason none, quantity 0. QA paper is the source of truth.';

alter table public.waste_log enable row level security;
drop policy if exists waste_log_all on public.waste_log;
create policy waste_log_all on public.waste_log for all using (true) with check (true);
grant select, insert, update, delete on public.waste_log to anon, authenticated, service_role;

create table if not exists public.wip_snapshot (
  id               uuid primary key default gen_random_uuid(),
  snap_date        date not null,
  flavor_code      text not null,
  flavor_name      text not null default '',
  bag_size         text not null default '',
  stage            text not null,
  quantity         numeric not null,
  unit             text not null,
  location         text not null,
  notes            text,
  entered_by       text not null,
  entered_by_email text,
  source           text not null default 'os',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint wip_snapshot_natural unique (snap_date, flavor_code, bag_size, stage, location),
  constraint wip_snapshot_flavor_chk check (length(btrim(flavor_code)) > 0),
  constraint wip_snapshot_size_chk check (bag_size in ('', '1.5 oz', '2.75 oz', '4 oz', 'other')),
  constraint wip_snapshot_stage_chk check (stage in ('seasoned_bulk', 'bagged_not_cased', 'cased_not_palletized')),
  constraint wip_snapshot_unit_chk check (unit in ('lb', 'kg', 'bags', 'cases', 'totes', 'each')),
  constraint wip_snapshot_qty_chk check (quantity >= 0),
  constraint wip_snapshot_location_chk check (length(btrim(location)) > 0),
  constraint wip_snapshot_by_chk check (length(btrim(entered_by)) > 0)
);

create index if not exists wip_snapshot_date_idx on public.wip_snapshot (snap_date desc);

comment on table public.wip_snapshot is
  'End-of-production-day WIP snapshot. One row per flavor/size/stage/location. Stages: seasoned_bulk (seasoned bulk not bagged), bagged_not_cased, cased_not_palletized.';

alter table public.wip_snapshot enable row level security;
drop policy if exists wip_snapshot_all on public.wip_snapshot;
create policy wip_snapshot_all on public.wip_snapshot for all using (true) with check (true);
grant select, insert, update, delete on public.wip_snapshot to anon, authenticated, service_role;

-- The os_private event triggers normally do this. Repeat it so the file
-- stands on its own.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'erp_reader') then
    execute 'grant select on public.waste_log, public.wip_snapshot to erp_reader';
    execute 'drop policy if exists erp_reader_select on public.waste_log';
    execute 'create policy erp_reader_select on public.waste_log for select to erp_reader using (true)';
    execute 'drop policy if exists erp_reader_select on public.wip_snapshot';
    execute 'create policy erp_reader_select on public.wip_snapshot for select to erp_reader using (true)';
  end if;
end $$;

notify pgrst, 'reload schema';
