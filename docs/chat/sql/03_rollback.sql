-- =====================================================================
-- 프로젝트 대화 1차 — 되돌리기 (02_apply.sql 전부를 적용 전 모양으로, 01_snapshot.sql 기준)
-- ⚠ 대화 내용(chat_*)과 「대화 참여」(project_members.role = 'chat') 행이 함께 사라진다.
--   0단계가 backup 스키마에 사본을 먼저 만든다. 승우 확인 뒤에만 실행할 것(데이터 삭제 포함).
-- 2026-12-12 확인: 운영 적용 직후 이 파일 0~6단계를 트랜잭션 안에서 실행 → 함수 본문·제약·정책 지문 4개가 스냅샷과 같고
--   chat 칸·함수·표·트리거·예약·Realtime 0개, 참여인원 158행(그 트랜잭션은 취소 — 운영은 적용 상태 그대로). 시험용 DB 에서도 같은 왕복 확인.
-- =====================================================================
begin;

-- 0. 사본(되살릴 때 쓰기)
create table if not exists backup.chat_messages_rollback      as select * from public.chat_messages;
create table if not exists backup.chat_message_logs_rollback  as select * from public.chat_message_logs;
create table if not exists backup.project_members_chat_rollback as select * from public.project_members where role = 'chat';

-- 1. 예약 · Realtime
select cron.unschedule(j.jobid) from cron.job j where j.jobname = 'chat-due';
alter publication supabase_realtime drop table public.chat_messages;

-- 2. 트리거
drop trigger if exists chat_projects_sys      on public.projects;
drop trigger if exists chat_members_sys       on public.project_members;
drop trigger if exists chat_events_sys        on public.project_events;
drop trigger if exists chat_weekly_sys        on public.weekly_reports;
drop trigger if exists chat_changelog_sys     on public.change_logs;
drop trigger if exists chat_docs_sys          on public.doc_issue_logs;
drop trigger if exists chat_messages_before_ins on public.chat_messages;
drop trigger if exists chat_messages_push     on public.chat_messages;

-- 3. 함수(표 행 모양을 돌려주는 함수가 있어 표보다 먼저)
drop function if exists public.chat_room_list();
drop function if exists public.chat_unread_counts();
drop function if exists public.chat_mark_read(uuid, timestamptz);
drop function if exists public.chat_set_mute(uuid, boolean);
drop function if exists public.chat_notice_ack();
drop function if exists public.chat_edit(uuid, text);
drop function if exists public.chat_delete(uuid);
drop function if exists public.chat_note_photo(uuid);
drop function if exists public.chat_push_targets(uuid);
drop function if exists public.chat_due_tick();
drop function if exists public.chat_on_projects();
drop function if exists public.chat_on_members();
drop function if exists public.chat_on_events();
drop function if exists public.chat_on_weekly();
drop function if exists public.chat_on_changelog();
drop function if exists public.chat_on_docs();
drop function if exists public.chat_messages_before_ins();
drop function if exists public.chat_push_notify();
drop function if exists public.chat_sys(uuid, text, text, jsonb);
drop function if exists public.chat_join(uuid, uuid);
drop function if exists public.chat_attach_clean(jsonb);
drop function if exists public.chat_participant_ids(uuid);
drop function if exists public.chat_my_name();
drop function if exists public.chat_mentions_clean(uuid[]);
drop function if exists public.chat_user_ok(uuid);
drop function if exists public.chat_uname(uuid);
drop function if exists public.chat_by(text);
drop function if exists public.chat_pm_text(uuid, text);
drop function if exists public.chat_role_text(text);
drop function if exists public.chat_period(date, date);

-- 4. 표
drop table if exists public.chat_message_logs;
drop table if exists public.chat_prefs;
drop table if exists public.chat_mutes;
drop table if exists public.chat_reads;
drop table if exists public.chat_messages;

-- 5. 참여인원 역할 · 권한 함수 · 정책 (스냅샷 그대로)
delete from public.project_members where role = 'chat';
alter table public.project_members drop constraint project_members_role_check;
alter table public.project_members add constraint project_members_role_check
  check (role = any (array['pm'::text, 'support'::text, 'contractor'::text]));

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

drop policy project_members_select on public.project_members;
create policy project_members_select on public.project_members for select to authenticated
  using (( select is_internal_staff() as is_internal_staff) or (project_id in ( select my_project_ids() as my_project_ids)));

-- 6. 설정 칸
alter table public.app_settings drop column if exists chat;

commit;
