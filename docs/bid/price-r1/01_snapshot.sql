-- 입찰관리 price-r1 — 스냅샷(적용 전 상태 기록 · 바꾸는 것 없음)
-- 이번 작업은 새 표·함수·예약만 만든다(기존 것을 고치지 않음). 적용 전 예약 목록과 bid_res_* 표가 없음을 기록.
select jobname, schedule, command from cron.job order by jobname;
select table_name from information_schema.tables where table_schema = 'public' and table_name like 'bid\_res\_%';
