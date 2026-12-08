-- Live regression check for the Target weekly auto-drop (run with execute_sql).
-- Uses ZZTEST fixture rows and a fixed clock. Everything rolls back: the block
-- always ends by raising. PASS shows as 'TARGET_AUTODROP_CHECK PASS'.
do $$
declare v_now timestamptz := '2026-12-08 15:00+00'; s text; n int; msg text;
begin
  -- week math: Monday to Sunday, America/Denver
  if os_private.target_week_start('2026-12-08 08:15-07') <> date '2026-12-07' then raise exception 'FAIL week tue'; end if;
  if os_private.target_week_start('2026-12-13 23:30-07') <> date '2026-12-07' then raise exception 'FAIL week sun night'; end if;
  if os_private.target_week_start('2026-12-14 06:30+00') <> date '2026-12-07' then raise exception 'FAIL utc monday before denver monday'; end if;
  if os_private.target_week_start('2026-12-14 07:30+00') <> date '2026-12-14' then raise exception 'FAIL denver monday'; end if;
  if os_private.demand_due_date('12/7/2026') <> date '2026-12-07' or os_private.demand_due_date('11/23/26') <> date '2026-11-23'
     or os_private.demand_due_date('2026-11-30') <> date '2026-11-30' or os_private.demand_due_date('') is not null
     or os_private.demand_due_date('ship 11/30/2026') is not null or os_private.demand_due_date('13/45/2026') is not null then
    raise exception 'FAIL due parse'; end if;

  insert into demand_lines (source, partner, po, dc, flavor, cases, bags, due_date, status, notes) values
    ('SPS', 'Target', 'ZZTEST1-0551', '0551', 'Ranch', 1, 72, '11/30/2026', 'Open', 'fixture'),
    ('SPS', 'Target', 'ZZTEST2-0551', '0551', 'Ranch', 1, 72, '12/7/2026',  'Open', 'fixture'),
    ('SPS', 'Target', 'ZZTEST3-0551', '0551', 'Ranch', 1, 72, '',           'Open', 'fixture'),
    ('SPS', 'Vistar Retail West', 'ZZTEST4', '', 'Ranch', 1, 72, '11/01/2026', 'Open', 'fixture'),
    ('SPS', 'Target', 'ZZTEST5-0551', '0551', 'Ranch', 1, 72, '11/30/2026', 'Open', 'fixture'),
    ('SPS', 'Target', 'ZZTEST6-0551', '0551', 'Ranch', 1, 72, '11/23/2026', 'New',  'fixture');
  insert into os_private.target_autodrop_hold (po_base, reason) values ('ZZTEST5', 'fixture hold');

  perform * from os_private.target_autodrop(false, v_now);

  select status into s from demand_lines where po = 'ZZTEST1-0551';
  if s <> 'Complete' then raise exception 'FAIL 1 last week not dropped (%)', s; end if;
  select count(*) into n from demand_lines where po = 'ZZTEST1-0551' and notes = 'fixture [[CLOSED:2026-12-08:target-past-week]]';
  if n <> 1 then raise exception 'FAIL 1 close tag'; end if;
  select status into s from demand_lines where po = 'ZZTEST2-0551';
  if s <> 'Open' then raise exception 'FAIL 2 current week dropped'; end if;
  select status into s from demand_lines where po = 'ZZTEST3-0551';
  if s <> 'Open' then raise exception 'FAIL 3 blank date dropped'; end if;
  select status into s from demand_lines where po = 'ZZTEST4';
  if s <> 'Open' then raise exception 'FAIL 4 non-Target dropped'; end if;
  select status into s from demand_lines where po = 'ZZTEST5-0551';
  if s <> 'Open' then raise exception 'FAIL 5 held PO dropped'; end if;
  select status into s from demand_lines where po = 'ZZTEST6-0551';
  if s <> 'Complete' then raise exception 'FAIL 6 New line not dropped'; end if;
  select count(*) into n from transactions where operator = 'target-autodrop' and detail like 'Target ZZTEST1 1 lines%';
  if n <> 1 then raise exception 'FAIL history entry %', n; end if;
  select count(*) into n from os_private.target_autodrop_log where po_base in ('ZZTEST1', 'ZZTEST6') and prior_status in ('Open', 'New');
  if n <> 2 then raise exception 'FAIL undo log %', n; end if;
  -- second run changes nothing
  select count(*) into n from os_private.target_autodrop(false, v_now) where po_base like 'ZZTEST%' and action = 'dropped';
  if n <> 0 then raise exception 'FAIL not idempotent'; end if;
  select count(*) into n from cron.job where jobname = 'target-autodrop' and active;
  if n <> 1 then raise exception 'FAIL cron job missing'; end if;
  raise exception 'TARGET_AUTODROP_CHECK PASS (rolled back)';
end $$;
