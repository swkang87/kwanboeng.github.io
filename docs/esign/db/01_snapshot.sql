-- 전자계약 적용 전 상태 남기기(읽기만). 결과를 저장소 밖에 보관한 뒤 02 를 돌린다.
select 'perm_keys' k, pg_get_functiondef('public.perm_keys()'::regprocedure) v
union all select 'app_settings cols', string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'app_settings'
union all select 'storage policies', string_agg(policyname || ' ' || cmd || ' ' || coalesce(qual, '') || ' / ' || coalesce(with_check, ''), E'\n' order by policyname) from pg_policies where schemaname = 'storage'
union all select 'buckets', string_agg(id || ' ' || public, ',' order by id) from storage.buckets
union all select 'esign objects', string_agg(proname, ',') from pg_proc where pronamespace = 'public'::regnamespace and proname like 'esign%'
union all select 'cron', string_agg(jobname, ',' order by jobname) from cron.job;
