-- Allergen inquiry / complaint log (Troy, 2026-12-07). Quality section, screen allergen-log.js.
-- One row per allergen question or complaint, with the approved answer in solution.
-- Applied on project otwjxqhhwljwfyqbfuxz on 2026-12-07. Kept here so the schema sits with the screen.
--
-- Open RLS, same plant pattern as waste_log and sqf_tasks. The os_private event triggers add
-- erp_reader_select and the audit_log trigger on CREATE TABLE.

create table if not exists public.allergen_log (
  id           uuid primary key default gen_random_uuid(),
  received_on  date not null,
  escalated_on date,
  entry_type   text not null default 'customer',
  channel      text,
  ticket_no    text,
  customer     text,
  product      text,
  allergen     text,
  question     text not null,
  handled_by   text,
  status       text not null default 'open',
  solution     text,
  source_ref   text,
  notes        text,
  created_by   text,
  updated_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint allergen_log_status_chk check (status in ('open', 'in_progress', 'answered', 'closed')),
  constraint allergen_log_type_chk check (entry_type in ('customer', 'internal', 'supplier', 'other')),
  constraint allergen_log_question_chk check (length(btrim(question)) > 0)
);

create index if not exists allergen_log_received_idx on public.allergen_log (received_on desc);
create index if not exists allergen_log_status_idx on public.allergen_log (status);

comment on table public.allergen_log is
  'Allergen inquiry and complaint log for Quality / SQF. One row per question or complaint: who asked, product, allergen, handled by, status, approved solution, source link.';

alter table public.allergen_log enable row level security;
drop policy if exists allergen_log_all on public.allergen_log;
create policy allergen_log_all on public.allergen_log for all using (true) with check (true);
grant select, insert, update, delete on public.allergen_log to anon, authenticated, service_role;
