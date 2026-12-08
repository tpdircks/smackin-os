-- Regression check for fn_apply_delta (run with execute_sql). Everything rolls
-- back: the block always ends by raising. PASS shows as 'APPLY_DELTA_CHECK PASS'.
do $$
declare v numeric; n int; it text;
begin
  select id into it from items order by id limit 1;
  delete from stock where item_id = it and location = 'ZZ-TEST-DELTA';
  -- 1 negative offset + positive return stays negative and is kept
  insert into stock(item_id,location,lot,qty) values (it,'ZZ-TEST-DELTA','',-500);
  perform fn_apply_delta(it,'ZZ-TEST-DELTA',144,null);
  select qty into v from stock where item_id=it and location='ZZ-TEST-DELTA' and lot='';
  if v is distinct from -356 then raise exception 'FAIL 1 got %', v; end if;
  -- 2 negative offset + further negative stays
  perform fn_apply_delta(it,'ZZ-TEST-DELTA',-44,null);
  select qty into v from stock where item_id=it and location='ZZ-TEST-DELTA' and lot='';
  if v is distinct from -400 then raise exception 'FAIL 2 got %', v; end if;
  -- 3 negative offset brought to exactly 0 is deleted
  perform fn_apply_delta(it,'ZZ-TEST-DELTA',400,null);
  select count(*) into n from stock where item_id=it and location='ZZ-TEST-DELTA' and lot='';
  if n <> 0 then raise exception 'FAIL 3 row kept'; end if;
  -- 4 positive row picked below zero is deleted (old behavior)
  perform fn_apply_delta(it,'ZZ-TEST-DELTA',100,'L1');
  perform fn_apply_delta(it,'ZZ-TEST-DELTA',-150,'L1');
  select count(*) into n from stock where item_id=it and location='ZZ-TEST-DELTA' and lot='L1';
  if n <> 0 then raise exception 'FAIL 4 row kept'; end if;
  -- 5 new row with negative delta is not created (old behavior)
  perform fn_apply_delta(it,'ZZ-TEST-DELTA',-10,'L2');
  select count(*) into n from stock where item_id=it and location='ZZ-TEST-DELTA' and lot='L2';
  if n <> 0 then raise exception 'FAIL 5 row created'; end if;
  -- 6 positive add to positive row
  perform fn_apply_delta(it,'ZZ-TEST-DELTA',10,'L3');
  perform fn_apply_delta(it,'ZZ-TEST-DELTA',5,'L3');
  select qty into v from stock where item_id=it and location='ZZ-TEST-DELTA' and lot='L3';
  if v is distinct from 15 then raise exception 'FAIL 6 got %', v; end if;
  raise exception 'APPLY_DELTA_CHECK PASS (rolled back)';
end $$;
