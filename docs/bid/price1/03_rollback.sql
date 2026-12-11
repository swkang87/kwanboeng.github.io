-- 03_rollback.sql — 02 되돌리기: 함수 3개를 스냅샷 정의로, 새 함수 2개 삭제. 칸 price_skip_over 는 남김(false 로) — 데이터 삭제 없음.
-- bid-collect 는 docs/bid/price1/snapshot_bid-collect/ 소스로 다시 배포.
begin;
do $do$ declare q record; begin
  for q in select def from backup.bid_price1_20261211 where kind = 'fn' loop execute q.def; end loop;
end $do$;
update public.bid_settings set price_skip_over = false where id = 1;
drop function if exists public.bid_price_shown(numeric, numeric, text, text, numeric);
drop function if exists public.bid_price_cap();
commit;
