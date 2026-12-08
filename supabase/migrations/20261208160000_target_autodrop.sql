-- Target weekly auto-drop (approved by Troy 2026-12-08).
-- Target ships weekly and is invoiced the day it ships, so a Target demand line
-- whose ship date is before the current ship week (Monday to Sunday,
-- America/Denver) must not stay Open. This sets those lines to Complete with
-- [[CLOSED:<Denver date>:target-past-week]] in notes, logs one History entry
-- (transactions: "Demand closed", operator target-autodrop) per PO, and keeps the
-- prior status and notes in os_private.target_autodrop_log so it can be undone.
-- POs listed in os_private.target_autodrop_hold are never dropped (use this when
-- SPS shows a PO unbilled or missing its ASN). Status change only. No deletes.
-- Additive: two private tables, three private functions, one cron job.

create table if not exists os_private.target_autodrop_hold (
  po_base text primary key,
  reason text not null,
  held_by text not null default 'manual',
  held_at timestamptz not null default now()
);

create table if not exists os_private.target_autodrop_log (
  id bigint generated always as identity primary key,
  run_at timestamptz not null default now(),
  week_start date not null,
  po_base text not null,
  line_id uuid not null,
  prior_status text,
  prior_notes text
);
create index if not exists target_autodrop_log_line on os_private.target_autodrop_log (line_id);

revoke all on os_private.target_autodrop_hold from public, anon, authenticated;
revoke all on os_private.target_autodrop_log from public, anon, authenticated;

-- Monday of the ship week that contains p_now, in America/Denver.
create or replace function os_private.target_week_start(p_now timestamptz default now())
returns date
language sql
stable
set search_path to 'pg_catalog'
as $$
  select date_trunc('week', (p_now at time zone 'America/Denver'))::date
$$;

-- demand_lines.due_date is text: 11/23/2026, 12/7/2026, 11/23/26 or 2026-11-23.
-- Anything else (blank, ranges, words) returns null and is never dropped.
create or replace function os_private.demand_due_date(p text)
returns date
language plpgsql
immutable
set search_path to 'pg_catalog'
as $$
declare m text[];
begin
  if p is null then return null; end if;
  m := regexp_match(btrim(p), '^(\d{4})-(\d{2})-(\d{2})');
  if m is not null then
    return make_date(m[1]::int, m[2]::int, m[3]::int);
  end if;
  m := regexp_match(btrim(p), '^(\d{1,2})/(\d{1,2})/(\d{2}|\d{4})$');
  if m is not null then
    return make_date(case when length(m[3]) = 2 then 2000 + m[3]::int else m[3]::int end, m[1]::int, m[2]::int);
  end if;
  return null;
exception when others then
  return null;
end;
$$;

create or replace function os_private.target_autodrop(p_dry_run boolean default false, p_now timestamptz default now())
returns table (po_base text, action text, lines int, cases numeric, bags numeric, ship_date date, week_start date)
language plpgsql
security definer
set search_path to 'public', 'os_private', 'pg_temp'
as $$
#variable_conflict use_column
declare
  v_week date := os_private.target_week_start(p_now);
  v_tag text := '[[CLOSED:' || to_char((p_now at time zone 'America/Denver')::date, 'YYYY-MM-DD') || ':target-past-week]]';
  r record;
begin
  for r in
    select g.base, g.ids, g.n, g.cs, g.bg, g.due,
           exists (select 1 from os_private.target_autodrop_hold h where h.po_base = g.base) as held
    from (
      select split_part(d.po, '-', 1) as base,
             array_agg(d.id) as ids,
             count(*)::int as n,
             coalesce(sum(d.cases), 0) as cs,
             coalesce(sum(d.bags), 0) as bg,
             max(os_private.demand_due_date(d.due_date)) as due
      from public.demand_lines d
      where d.partner ilike '%target%'
        and coalesce(d.status, 'Open') in ('Open', 'New')
        and os_private.demand_due_date(d.due_date) < v_week
      group by 1
    ) g
    order by g.base
  loop
    po_base := r.base; lines := r.n; cases := r.cs; bags := r.bg; ship_date := r.due; week_start := v_week;
    if r.held then
      action := 'held';
    elsif p_dry_run then
      action := 'would drop';
    else
      insert into os_private.target_autodrop_log (week_start, po_base, line_id, prior_status, prior_notes)
      select v_week, r.base, d.id, d.status, d.notes from public.demand_lines d where d.id = any (r.ids);

      update public.demand_lines d
         set status = 'Complete',
             notes = case when position(v_tag in coalesce(d.notes, '')) > 0 then d.notes
                          else btrim(coalesce(d.notes, '') || ' ' || v_tag) end
       where d.id = any (r.ids);

      insert into public.transactions (action, detail, operator)
      values ('Demand closed',
              'Target ' || r.base || ' ' || r.n || ' lines, ' || r.cs || ' cases. Ship date '
                || to_char(r.due, 'MM/DD/YYYY') || ' is before the ship week of '
                || to_char(v_week, 'MM/DD/YYYY') || '. Target ships weekly and is invoiced the day it ships. '
                || v_tag,
              'target-autodrop');
      action := 'dropped';
    end if;
    return next;
  end loop;
end;
$$;

revoke all on function os_private.target_week_start(timestamptz) from public, anon, authenticated;
revoke all on function os_private.demand_due_date(text) from public, anon, authenticated;
revoke all on function os_private.target_autodrop(boolean, timestamptz) from public, anon, authenticated;

-- Hourly at :07 UTC. A no-op when nothing is past the ship week.
do $$
declare j record;
begin
  for j in select jobid from cron.job where jobname = 'target-autodrop' loop
    perform cron.unschedule(j.jobid);
  end loop;
  perform cron.schedule('target-autodrop', '7 * * * *', 'select count(*) from os_private.target_autodrop(false)');
end $$;
