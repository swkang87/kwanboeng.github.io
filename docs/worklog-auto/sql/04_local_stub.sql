-- 로컬 시험용 — docs/timeline/sql/04_local_stub.sql 뒤에 더하는 최소 표(이름·칸만 운영과 같음)
create table teams(id int primary key, name text);
alter table users add team_id int, add leave_date date;
alter table perms add k text;
create or replace function has_perm(k text) returns boolean language sql stable security definer as $$ select exists(select 1 from perms p where p.id = get_my_user_id() and (p.k = $1 or p.k is null)) $$;
create table app_settings(id int primary key, admin_team_name text);
create table weekly_reports(id uuid primary key default gen_random_uuid(), project_id uuid, progress_pct int, prev_pct int, reported_by uuid, created_at timestamp);
create table official_letters(id uuid primary key default gen_random_uuid(), issued_date date, doc_no text, title text, project_id uuid, author_id uuid, status text, imported boolean, kind text, created_at timestamptz default now());
create table doc_issue_logs(id bigserial primary key, created_at timestamptz, created_by uuid, doc_type text, project_id uuid, title text, detail jsonb);
create table project_events(id uuid primary key default gen_random_uuid(), project_id uuid, type text, title text, event_date date);
create table shared_todos(id uuid primary key default gen_random_uuid(), title text, scope text, status text, completed_by uuid, completed_at timestamptz);
create table work_logs(id uuid primary key default gen_random_uuid(), user_id uuid, log_date date, tasks jsonb not null default '[]', issues text, overtime boolean, overtime_start text, overtime_end text, overtime_reason text);
create table admin_work_logs(id uuid primary key default gen_random_uuid(), user_id uuid, log_date date, tasks jsonb, issues text);
