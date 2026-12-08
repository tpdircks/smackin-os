-- Undo for target_autodrop.sql (2026-12-08).
-- 1) Put every dropped line back to its prior status and notes.
-- 2) Log the reopen in History.
-- 3) Remove the cron job, functions and private tables.
-- Run 1 and 2 only to reopen lines but keep the rule. Run 3 only to stop the rule
-- but keep what it closed.

-- 1 + 2: reopen (only lines still in the state the auto-drop left them).
with last as (
  select distinct on (l.line_id) l.line_id, l.po_base, l.prior_status, l.prior_notes
  from os_private.target_autodrop_log l
  order by l.line_id, l.run_at desc, l.id desc
), re as (
  update public.demand_lines d
     set status = coalesce(last.prior_status, 'Open'), notes = last.prior_notes
    from last
   where d.id = last.line_id
     and d.status = 'Complete'
     and d.notes like '%:target-past-week]]%'
  returning last.po_base
)
insert into public.transactions (action, detail, operator)
select 'Demand reopened', 'Target ' || po_base || ' ' || count(*) || ' lines reopened (undo of target-past-week auto-drop)', 'target-autodrop-undo'
from re group by po_base;

-- 3: remove the rule.
do $$
declare j record;
begin
  for j in select jobid from cron.job where jobname = 'target-autodrop' loop
    perform cron.unschedule(j.jobid);
  end loop;
end $$;
drop function if exists os_private.target_autodrop(boolean, timestamptz);
drop function if exists os_private.demand_due_date(text);
drop function if exists os_private.target_week_start(timestamptz);
drop table if exists os_private.target_autodrop_log;
drop table if exists os_private.target_autodrop_hold;
