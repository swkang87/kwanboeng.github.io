-- 입찰관리 tune4 — 되돌리기
-- 영향 범위: 예약 'bid-text-purge' 해제 · 함수 bid_text_purge 삭제 · 상태 제약을 예전 값으로.
--   표 bid_text_purge_logs · 칸 text_keep_days · expired_at 은 남김(표·칸 삭제 금지 — 쓰는 곳만 없어짐).
--   이미 비운 줄(status 'expired')은 상태 제약 전에 'failed' 로 바꿈(본문은 이미 없음 — 화면 「다시 읽기」로 다시 받음).
begin;
select cron.unschedule('bid-text-purge') where exists (select 1 from cron.job where jobname = 'bid-text-purge');
drop function if exists public.bid_text_purge(int, text, int);
update public.bid_notice_texts set status = 'failed' where status = 'expired';
alter table public.bid_notice_texts drop constraint bid_notice_texts_status_check;
alter table public.bid_notice_texts add constraint bid_notice_texts_status_check check (status = any (array['ok','notext','failed']));
commit;
