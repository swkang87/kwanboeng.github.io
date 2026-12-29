-- =====================================================================
-- 프로젝트 대화 1차 — 스냅샷 (적용 전 정의, 2026-12-12 05:30 UTC 조회)
-- 02_apply.sql 이 바꾸는 기존 객체의 원래 모양. 03_rollback.sql 이 이 내용으로 되돌린다.
--   · project_members_role_check 제약
--   · project_members_select 정책
--   · my_project_ids() · my_project_peer_ids()
--   · app_settings 칸 목록(chat 칸 없음)
-- 새로 만드는 표·함수·트리거·예약은 적용 전에 없었다(chat_* 이름 0개 — pg_tables · pg_proc 조회).
-- =====================================================================

-- 1) 제약
-- alter table public.project_members add constraint project_members_role_check
--   check (role = any (array['pm'::text, 'support'::text, 'contractor'::text]));
-- 적용 전 역할별 행 수: pm 99 · support 42 · contractor 17 (합 158), 유일 제약 (project_id, user_id)

-- 2) 정책 (대상 authenticated)
-- create policy project_members_select on public.project_members for select to authenticated
--   using (( select is_internal_staff() as is_internal_staff) or (project_id in ( select my_project_ids() as my_project_ids)));
-- (project_members_write [ALL] to authenticated using/with check (select is_internal_staff()) — 바꾸지 않음)

-- 3) 함수 (소유자 postgres, 실행 권한 postgres · authenticated · service_role)
CREATE OR REPLACE FUNCTION public.my_project_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select m.project_id from public.project_members m join public.users u on u.id = m.user_id
   where u.auth_id = auth.uid() and public.is_active_user()
  union
  select p.id from public.projects p join public.users u on u.id = p.pm_id
   where u.auth_id = auth.uid() and public.is_active_user()
$function$;

CREATE OR REPLACE FUNCTION public.my_project_peer_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select m.user_id from public.project_members m where m.project_id in (select public.my_project_ids())
  union
  select p.pm_id from public.projects p where p.id in (select public.my_project_ids()) and p.pm_id is not null
  union
  select u.id from public.users u where u.auth_id = auth.uid() and public.is_active_user()
$function$;

-- 4) app_settings 칸: id smallint · admin_team_name · synced_at · synced_by · doc_writer_teams · project_no · g2b (행 1개)
-- 5) Realtime(supabase_realtime) 표: staff_status · polls · poll_options · poll_votes · home_signals
-- 6) pg_cron: bid-collect(*/30) · bid-ai(10,40) — chat-due 없음
