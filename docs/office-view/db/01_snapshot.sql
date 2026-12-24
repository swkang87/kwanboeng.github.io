-- 적용 전 상태 확인용(읽기만). 결과를 03_rollback.sql 과 대조한다. 적용 전 staff_status · staff_status_log 는 0행이었다.
select 'fn ' || p.oid::regprocedure::text as k, md5(replace(p.prosrc, chr(13), '')) as v from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname in ('home_today_at','home_today','staff_status_before','staff_status_after','in_work_hours','staff_status_target_ok')
union all select 'con ' || conname, pg_get_constraintdef(oid) from pg_constraint where conrelid in ('public.staff_status'::regclass, 'public.staff_status_log'::regclass)
union all select 'pol ' || policyname, concat_ws(' | ', cmd, roles::text, qual, with_check) from pg_policies where tablename in ('staff_status','staff_status_log','office_layouts')
order by 1;
