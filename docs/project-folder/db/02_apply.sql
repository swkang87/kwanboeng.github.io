-- 발주처 약칭 + 용역 폴더 이름 규칙 (2026-12-29)
-- 영향: projects 새 칸 client_short(처음엔 모두 빈 값) · 트리거 2개 · app_settings 새 칸 project_folder(처음 값) · 함수 5개. 기존 칸·정책은 그대로.
-- 폴더 이름은 project_folder_name() 한 곳에서만 만든다 — 화면은 project_folder_names(), 서버(NAS 저장 등)는 project_folder_name() 을 부른다.
-- 되돌리기 = 03_rollback.sql
begin;

alter table public.projects add column if not exists client_short text;
alter table public.app_settings add column if not exists project_folder jsonb;
update public.app_settings set project_folder = '{"sep":"_","name_max":40}'::jsonb where id = 1 and project_folder is null;

-- 폴더에 못 쓰는 글자(\ / : * ? " < > |)·제어 문자·밑줄(구분자) → 공백, 연속 공백 하나로, 앞뒤 공백 제거
create or replace function public.project_folder_clean(p_text text)
returns text language sql immutable set search_path to 'public' as $function$
  select btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '[\\/:*?"<>|_[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g'))
$function$;

-- {관리번호}_{발주처약칭}_{용역명 앞 N자}. 약칭이 비면 빼고, 관리번호가 없으면 NULL(폴더를 만들 수 없음)
create or replace function public.project_folder_name(p_mgmt_no text, p_client_short text, p_name text)
returns text language plpgsql stable security definer set search_path to 'public' as $function$
declare
  v_cfg jsonb; v_sep text; v_max int; v_no text := project_folder_clean(p_mgmt_no); v_out text;
begin
  if v_no = '' then return null; end if;
  select project_folder into v_cfg from app_settings where id = 1;
  v_sep := coalesce(v_cfg->>'sep', '_');
  v_max := coalesce((v_cfg->>'name_max')::int, 40);
  v_out := concat_ws(v_sep, v_no,
    nullif(rtrim(project_folder_clean(p_client_short), ' .'), ''),
    nullif(rtrim(left(project_folder_clean(p_name), v_max), ' .'), ''));
  return v_out;
end $function$;

-- 화면용 묶음: [{k, no, short, name}] → k 마다 폴더 이름. 내부 직원만, 한 번에 1000줄까지
create or replace function public.project_folder_names(p_rows jsonb)
returns table (k text, folder text) language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not coalesce((select is_internal_staff()), false) then raise exception '권한이 없습니다' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 1000 then raise exception '목록 모양이 맞지 않습니다' using errcode = '22023'; end if;
  return query select r->>'k', project_folder_name(r->>'no', r->>'short', r->>'name') from jsonb_array_elements(p_rows) r;
end $function$;

-- 저장할 때 정리(빈 값 = NULL)
create or replace function public.projects_client_short_norm()
returns trigger language plpgsql set search_path to 'public' as $function$
begin
  new.client_short := nullif(project_folder_clean(new.client_short), '');
  return new;
end $function$;

-- 바뀐 기록은 여기 한 곳에서만(화면은 따로 남기지 않는다)
create or replace function public.projects_client_short_log()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if new.client_short is distinct from old.client_short then
    insert into public.change_logs (project_id, field_name, old_value, new_value, changed_by)
    values (new.id, '발주처 약칭', old.client_short, new.client_short, public.get_my_user_id());
  end if;
  return null;
end $function$;

alter table public.projects drop constraint if exists projects_client_short_chk;
alter table public.projects add constraint projects_client_short_chk check (char_length(client_short) between 1 and 20);
drop trigger if exists projects_client_short_norm_trg on public.projects;
create trigger projects_client_short_norm_trg before insert or update of client_short on public.projects for each row execute function public.projects_client_short_norm();
drop trigger if exists projects_client_short_log_trg on public.projects;
create trigger projects_client_short_log_trg after update of client_short on public.projects for each row execute function public.projects_client_short_log();

revoke all on function public.project_folder_name(text, text, text) from public, anon, authenticated;
revoke all on function public.project_folder_names(jsonb) from public, anon;
revoke all on function public.projects_client_short_norm() from public, anon, authenticated;
revoke all on function public.projects_client_short_log() from public, anon, authenticated;
revoke all on function public.project_folder_clean(text) from public, anon;
grant execute on function public.project_folder_name(text, text, text) to service_role;
grant execute on function public.project_folder_names(jsonb) to authenticated, service_role;
grant execute on function public.project_folder_clean(text) to authenticated, service_role;   -- 저장 트리거가 저장하는 사람 권한으로 부른다

commit;
