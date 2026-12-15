-- 입찰관리 price-r1 — 되돌리기
-- 예약을 지우고 수집을 끈다. 새 표(bid_res_*)는 남김(표 삭제 금지 — 연구 자료). Edge Function bid-result 삭제는 대시보드에서 승우님이.
begin;
select cron.unschedule('bid-result') where exists (select 1 from cron.job where jobname = 'bid-result');
update public.bid_res_settings set enabled = false, updated_at = now() where id = 1;
commit;
