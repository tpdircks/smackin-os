-- fn_apply_delta: keep count-correction rows that were already negative.
-- Bug (Dec 7, 2026): the old body deleted any row with qty <= 0 after the
-- upsert. A positive return or receipt into a negative RECEIVING offset row
-- (where inventory syncs park count corrections) left it still negative, so
-- the row was deleted and the correction was lost. Sidelines PO SID-P000258
-- returns overstated BAG4-L01, BAG4-L02, BAG15-S02 and BAG15-S03 by 24,516 bags.
-- New rule:
--   result = 0                      -> delete (empty row)
--   result < 0 and prior null/>= 0  -> delete (same as before: a pick from a
--                                      row that did not exist or was positive)
--   result < 0 and prior < 0        -> keep (count-correction offset row)
--   result > 0                      -> keep
-- Signature, search_path and grants are unchanged.
create or replace function public.fn_apply_delta(p_item text, p_loc text, p_delta numeric, p_lot text default null)
returns void
language plpgsql
set search_path = public
as $function$
declare
  v_lot   text := coalesce(p_lot, '');
  v_prior numeric;
  v_new   numeric;
begin
  select qty into v_prior from stock
   where item_id = p_item and location = p_loc and lot = v_lot
   for update;
  insert into stock (item_id, location, lot, qty) values (p_item, p_loc, v_lot, p_delta)
  on conflict (item_id, location, lot) do update set qty = stock.qty + excluded.qty, updated_at = now()
  returning qty into v_new;
  if v_new = 0 or (v_new < 0 and (v_prior is null or v_prior >= 0)) then
    delete from stock where item_id = p_item and location = p_loc and lot = v_lot;
  end if;
end; $function$;
