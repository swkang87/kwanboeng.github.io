-- 03_rollback.sql — 02 되돌리기: 함수 3개를 스냅샷 정의로, bid_price_shown 삭제(함수만 — 데이터 삭제 없음).
-- 칸 price_mode 는 남기고 'include'(예전처럼 다 보임)로 둔다. 화면은 이 칸이 있어도 없어도 동작한다.
begin;
do $do$ declare q record; begin
  for q in select def from backup.bid_price1_20261211 where kind = 'fn' loop execute q.def; end loop;
end $do$;
update public.bid_settings set price_mode = 'include' where id = 1;
drop function if exists public.bid_price_shown(numeric, numeric, text, text, numeric);
commit;
