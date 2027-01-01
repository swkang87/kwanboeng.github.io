-- 내 PC 의 빈 PostgreSQL 에서만 쓰는 흉내(운영 DB 에 돌리지 말 것). 실제 권한 함수 대신 시험용 판정을 쓴다.
create role anon; create role authenticated; create role service_role bypassrls;
create schema extensions; create extension pgcrypto schema extensions;
create schema storage; create schema net; create schema cron;
grant usage on schema public, storage, extensions to anon, authenticated, service_role;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security; grant select, insert, update, delete on storage.objects to authenticated;
create table net.calls (body jsonb); create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as 'insert into net.calls values (body); select 1::bigint';
create function cron.schedule(text, text, text) returns bigint language sql as 'select 1::bigint'; create function cron.unschedule(text) returns boolean language sql as 'select true';
create table public.users (id uuid primary key default gen_random_uuid(), name text, role text, auth_id uuid default gen_random_uuid(), email text, leave_date date, contract boolean default false);
create table public.projects (id uuid primary key default gen_random_uuid(), name text); create table public.vendors (id uuid primary key default gen_random_uuid(), name text);
create table public.app_settings (id smallint primary key); insert into public.app_settings values (1);
create table public.doc_company_seals (id uuid primary key default gen_random_uuid(), kind text, image_path text, is_default boolean default true, active boolean default true, sort_order int default 0, created_at timestamptz default now());
create table public.push_subscriptions (id uuid primary key default gen_random_uuid(), user_id uuid, endpoint text, p256dh text, auth text);
create function public.get_my_user_id() returns uuid language sql stable security definer as $$ select id from public.users where auth_id::text = current_setting('request.jwt.claims', true)::jsonb ->> 'sub' $$;
create function public.get_my_role() returns text language sql stable security definer as $$ select role from public.users where id = public.get_my_user_id() $$;
create function public.perm_for_user(p uuid, k text) returns boolean language sql stable security definer as $$ select coalesce((select role = 'admin' or contract from public.users where id = p), false) $$;
create function public.has_perm(k text) returns boolean language sql stable security definer as $$ select public.perm_for_user(public.get_my_user_id(), k) $$;
