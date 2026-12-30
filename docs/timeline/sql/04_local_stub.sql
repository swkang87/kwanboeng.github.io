-- 로컬 시험용 최소 표·함수(운영과 이름·칸만 같음)
create role anon; create role authenticated;
create table users(id uuid primary key, name text, role text);
create table perms(id uuid);
create table projects(id uuid primary key, name text, mgmt_no text, pm_id uuid);
create table chat_messages(id uuid primary key, project_id uuid references projects(id), author_id uuid, author_name text, kind text, body text default '',
  attachments jsonb not null default '[]', sys_type text, deleted boolean not null default false, created_at timestamptz default now());
create function u(i int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid $$;
create function me(i int) returns void language sql as $$ select set_config('t.me', u(i)::text, false) $$;
create function get_my_user_id() returns uuid language sql stable as $$ select nullif(current_setting('t.me', true), '')::uuid $$;
create function is_internal_staff() returns boolean language sql stable security definer as $$ select exists(select 1 from users where id = get_my_user_id() and role <> 'contractor') $$;
create function has_perm(k text) returns boolean language sql stable security definer as $$ select exists(select 1 from perms where id = get_my_user_id()) $$;
create function chat_user_ok(p uuid) returns boolean language sql stable security definer as $$ select exists(select 1 from users where id = p and role <> 'contractor') $$;
