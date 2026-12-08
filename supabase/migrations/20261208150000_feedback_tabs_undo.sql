-- Undo for 20261208150000_feedback_tabs.sql. Do not run unless rolling back.
-- Drops the tab and complaint columns. Any complaint or other feedback entries saved
-- after the migration would lose their tab and complaint fields, and would show under
-- the allergen log again. Export them first:
--   select * from public.allergen_log where category <> 'allergen_question' or lot_code is not null
--     or complaint_category is not null or investigation is not null or corrective_action is not null;
-- The app (v340) keeps working after the undo: every row shows under Allergen questions,
-- and the other two tabs say they need the database update.

begin;

drop index if exists public.allergen_log_category_idx;
alter table public.allergen_log drop constraint if exists allergen_log_complaint_cat_chk;
alter table public.allergen_log drop constraint if exists allergen_log_category_chk;

alter table public.allergen_log
  drop column if exists closed_on,
  drop column if exists corrective_action,
  drop column if exists root_cause,
  drop column if exists investigation,
  drop column if exists complaint_category,
  drop column if exists incident_date,
  drop column if exists purchase_location,
  drop column if exists best_by,
  drop column if exists lot_code,
  drop column if exists category;

comment on table public.allergen_log is
  'Allergen inquiry and complaint log for Quality / SQF. One row per question or complaint: who asked, product, allergen, handled by, status, approved solution, source link.';

commit;
