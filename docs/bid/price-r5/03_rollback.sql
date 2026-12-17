-- 입찰관리 price-r5 — 되돌리기(새 표를 없앰). ⚠ 표 안 그룹 값도 사라진다 — 지우기 전에 아래 첫 줄로 값을 저장소 밖에 받아 둘 것.
-- 실행은 승우 결정(멈춤 조건 1 — 표 삭제). 받아 두기:
--   select json_agg(t) from public.bid_res_firm_groups t;
begin;
drop table if exists public.bid_res_firm_groups;
drop function if exists public.bid_res_firm_groups_touch();
commit;
