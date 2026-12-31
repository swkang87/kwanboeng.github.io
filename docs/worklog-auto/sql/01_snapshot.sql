-- 적용 전 확인: worklog_days 함수가 없어야 한다(0). 표·정책은 바꾸지 않으므로 다른 스냅샷은 필요 없다.
select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'worklog_days';
