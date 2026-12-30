-- 홈페이지 문의하기 — 적용 전 상태 확인(읽기만). 적용 전 기대: 표·함수·예약 모두 0
select (select count(*) from pg_class where relname in ('contact_inquiries','contact_settings') and relnamespace = 'public'::regnamespace) as tables,
       (select count(*) from pg_proc where proname like 'contact\_%' and pronamespace = 'public'::regnamespace) as functions,
       (select count(*) from cron.job where jobname like 'contact-%') as jobs,
       (select count(*) from storage.buckets where id = 'contact-files') as buckets;
