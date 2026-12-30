-- 적용 전 확인(읽기만). 적용 뒤·롤백 뒤와 비교한다. perm_keys 본문이 02·03 에 적힌 목록과 다르면(다른 작업이 키를 더했으면) 02·03 을 먼저 고친다.
select 'perm_keys' k, array_to_string(public.perm_keys(), ',') v
union all select 'table', relname from pg_class where relnamespace = 'public'::regnamespace and relname like 'leave_cert%'
union all select 'column', column_name from information_schema.columns where table_schema = 'public' and table_name = 'app_settings' and column_name = 'leave_cert'
union all select 'function', oid::regprocedure::text from pg_proc where pronamespace = 'public'::regnamespace and proname like 'leave_cert%'
union all select 'policy', policyname from pg_policies where (schemaname = 'storage' and policyname like '%seal%') or tablename = 'leave_certs'
order by 1, 2;
