-- 입찰관리 price-r5 — 적용 전 확인(읽기만). 새 표라 스냅샷할 데이터는 없다: 표가 아직 없는지만 본다.
select to_regclass('public.bid_res_firm_groups') as exists_before;  -- null 이어야 함
