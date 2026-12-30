-- 진행현황·직원 타임라인 — 적용 전 상태 (읽기만). 결과가 모두 0 이어야 02 를 적용한다.
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname like 'project_timeline%') as tables,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'timeline\_%') as functions,
       (select count(*) from pg_trigger where tgname = 'chat_messages_timeline_trg') as triggers;
