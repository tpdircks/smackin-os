-- v328 (TSO-15, approved by Troy Dircks 2026-11-30).
-- Re-importing an SPS PO must never reopen or replace a demand line that is
-- already Complete (or any other closed status), and must not add an Open twin.
-- Applies to the two automatic importers: "SPS Auto" (DB.importDemand from the
-- hourly Target CSV run) and "SPS Feed" (sps-sync upsert). An incoming Open/New
-- row that matches a closed row on id, or on source + partner + PO + DC + flavor,
-- is skipped. Skipping a row in a BEFORE INSERT trigger also skips its
-- ON CONFLICT DO UPDATE, so the closed row keeps its status. Nothing is deleted.
create schema if not exists os_private;

create or replace function os_private.demand_keep_complete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(new.status, 'Open') not in ('Open', 'New') then
    return new;
  end if;
  if coalesce(new.imported_by, '') not in ('SPS Auto', 'SPS Feed') then
    return new;
  end if;
  if exists (
    select 1
    from public.demand_lines d
    where d.po = new.po
      and coalesce(d.status, 'Open') not in ('Open', 'New')
      and (
        d.id = new.id
        or (
          coalesce(d.source, '') = coalesce(new.source, '')
          and lower(coalesce(d.partner, '')) = lower(coalesce(new.partner, ''))
          and coalesce(d.dc, '') = coalesce(new.dc, '')
          and lower(coalesce(nullif(d.flavor_code, ''), d.flavor, '')) = lower(coalesce(nullif(new.flavor_code, ''), new.flavor, ''))
        )
      )
  ) then
    return null;
  end if;
  return new;
end;
$$;

revoke all on function os_private.demand_keep_complete() from public;

drop trigger if exists demand_keep_complete on public.demand_lines;
create trigger demand_keep_complete
  before insert on public.demand_lines
  for each row execute function os_private.demand_keep_complete();
