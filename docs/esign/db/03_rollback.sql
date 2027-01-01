-- 되돌리기: 화면을 먼저 이전 판으로 되돌린 뒤 돌린다. 표(계약·기록)와 보관함 파일은 남긴다(데이터 삭제 금지) — 정책과 함수가 없으면 아무도 못 본다.
begin;
select cron.unschedule('esign-tick');
drop policy if exists esign_files_insert on storage.objects;
drop policy if exists esign_files_select on storage.objects;
drop policy if exists esign_seal_select on storage.objects;
drop policy if exists esign_contracts_select on public.esign_contracts;
drop policy if exists esign_events_select on public.esign_events;
drop policy if exists esign_mails_select on public.esign_mails;
do $g$ declare f record; begin
  for f in select oid::regprocedure s from pg_proc where pronamespace = 'public'::regnamespace and proname like 'esign\_%' and proname <> 'esign_events_guard' loop execute format('drop function %s', f.s); end loop;
end $g$;
commit;
