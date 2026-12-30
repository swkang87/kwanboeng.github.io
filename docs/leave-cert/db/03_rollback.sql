-- 되돌리기: 화면을 먼저 이전 판으로 되돌린 뒤 돌린다. 표 leave_certs 와 app_settings.leave_cert 값은 남긴다(발급 기록 — 데이터 삭제 금지).
begin;
drop policy if exists leave_cert_seal_select on storage.objects;
drop policy if exists leave_certs_select on public.leave_certs;   -- 정책이 없으면 아무도 못 봄(기록은 그대로)
drop function if exists public.leave_cert_seal_path();
drop function if exists public.leave_cert_issue(text, uuid, uuid, integer);
drop function if exists public.leave_cert_item(uuid);
create or replace function public.perm_keys() returns text[] language sql immutable set search_path to 'public' as $f$
  select array['worklog_admin','perf','tax','payroll','payroll_bank','staff','account','system',
               'project_admin','project_manage','leave_approve','leave_admin',
               'worklog_all','worklog_history','supply_admin','notice','company_events',
               'letter_admin','docs_letter','docs_photo','docs_chaksu','docs_contract','letter_delete','letter_confirm',
               'project_no','contrib_admin','project_archive','bid','home_manage']::text[]
$f$;
commit;
