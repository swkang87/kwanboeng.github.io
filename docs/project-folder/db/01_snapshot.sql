-- 적용 전 확인(읽기만). 결과를 적용 뒤·롤백 뒤와 비교한다.
select 'column' k, table_name || '.' || column_name v from information_schema.columns
 where table_schema = 'public' and ((table_name = 'projects' and column_name = 'client_short') or (table_name = 'app_settings' and column_name = 'project_folder'))
union all select 'trigger', tgname from pg_trigger where tgrelid = 'public.projects'::regclass and not tgisinternal
union all select 'function', oid::regprocedure::text from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'project_folder%' or proname like 'projects_client_short%')
order by 1, 2;
