-- Complaints and feedback tabs on public.allergen_log (Troy, 2026-12-08).
-- Screen: allergen-log.js, Quality > Complaints and feedback.
-- One table, three tabs, picked by the new category column:
--   complaint          Ken Tschanz's SQF complaint log
--   allergen_question  customer allergen questions and internal allergen rulings
--   other_feedback     general customer questions and other feedback
-- Adds the complaint fields: lot code, best-by, where bought, incident date,
-- complaint category, investigation, root cause, corrective action, date closed.
-- Additive only. No row is deleted. Undo: 20261208150000_feedback_tabs_undo.sql.
-- Open RLS and grants on the table are unchanged (allergen_log_all, for all, true).

begin;

alter table public.allergen_log
  add column if not exists category           text not null default 'allergen_question',
  add column if not exists lot_code           text,
  add column if not exists best_by            date,
  add column if not exists purchase_location  text,
  add column if not exists incident_date      date,
  add column if not exists complaint_category text,
  add column if not exists investigation      text,
  add column if not exists root_cause         text,
  add column if not exists corrective_action  text,
  add column if not exists closed_on          date;

alter table public.allergen_log drop constraint if exists allergen_log_category_chk;
alter table public.allergen_log add constraint allergen_log_category_chk
  check (category in ('complaint', 'allergen_question', 'other_feedback'));

alter table public.allergen_log drop constraint if exists allergen_log_complaint_cat_chk;
alter table public.allergen_log add constraint allergen_log_complaint_cat_chk
  check (complaint_category is null or complaint_category in ('foreign_material', 'quality', 'allergen_reaction', 'illness', 'packaging', 'other'));

create index if not exists allergen_log_category_idx on public.allergen_log (category, status);

-- Backfill. All 7 rows on file are allergen questions or internal allergen rulings:
-- 5 customer questions (tickets 304327974, 304766796, 307220162, 307501342, 308053605)
-- and Brittney Christensen's 2 internal rulings (11/02 Birthday Cake, 11/10 flavor classes).
-- None is a complaint. The 2 closed rows are Brittney's rulings, answered the day they
-- came in, so closed_on = received_on. Any other closed row uses its last save date.
update public.allergen_log set category = 'allergen_question' where category is distinct from 'allergen_question';
update public.allergen_log set closed_on = received_on
  where status = 'closed' and closed_on is null and entry_type = 'internal';
update public.allergen_log set closed_on = (updated_at at time zone 'America/Denver')::date
  where status = 'closed' and closed_on is null;

comment on table public.allergen_log is
  'Quality complaints and feedback log. category picks the tab: complaint (SQF complaint log), allergen_question, other_feedback. One row per complaint, question, or piece of feedback, with who handled it, status, and the solution.';
comment on column public.allergen_log.category is 'Tab: complaint, allergen_question, other_feedback.';
comment on column public.allergen_log.complaint_category is 'Complaints only: foreign_material, quality, allergen_reaction, illness, packaging, other.';

commit;

-- Check after running:
-- select category, status, count(*) from public.allergen_log group by 1, 2 order by 1, 2;
-- Expect 7 rows, all allergen_question (2 closed, 3 in_progress, 2 open as of 2026-12-08).
