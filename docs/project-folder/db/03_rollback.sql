-- 되돌리기: 트리거·제약·함수만 없앤다. 새 칸 두 개(projects.client_short · app_settings.project_folder)와 그 값은 남긴다(데이터 삭제 금지 — 옛 화면은 이 칸을 읽지 않음).
-- 화면(v2.56.0)을 먼저 이전 판으로 되돌린 뒤 돌린다. 다시 적용 = 02_apply.sql
begin;
drop trigger if exists projects_client_short_norm_trg on public.projects;
drop trigger if exists projects_client_short_log_trg on public.projects;
alter table public.projects drop constraint if exists projects_client_short_chk;
drop function if exists public.projects_client_short_norm();
drop function if exists public.projects_client_short_log();
drop function if exists public.project_folder_names(jsonb);
drop function if exists public.project_folder_name(text, text, text);
drop function if exists public.project_folder_clean(text);
commit;
