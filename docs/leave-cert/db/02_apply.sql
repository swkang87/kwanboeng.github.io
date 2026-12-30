-- 연차 사용 확인서(2026-12-31). 영향: 새 표 leave_certs · 새 함수 3 · app_settings 새 칸 1 · 권한 키 leave_cert 추가 · storage 보기 정책 1.
-- 기존 표의 행·기존 정책은 바꾸지 않는다. 되돌리기 = 03_rollback.sql
begin;
set local lock_timeout = '3s';

-- 권한 키: leave_cert(다른 직원 확인서 발급·전체 발급 기록). 기본 = perm_default_for 의 else(관리자 + 관리팀)
create or replace function public.perm_keys() returns text[] language sql immutable set search_path to 'public' as $f$
  select array['worklog_admin','perf','tax','payroll','payroll_bank','staff','account','system',
               'project_admin','project_manage','leave_approve','leave_admin',
               'worklog_all','worklog_history','supply_admin','notice','company_events',
               'letter_admin','docs_letter','docs_photo','docs_chaksu','docs_contract','letter_delete','letter_confirm',
               'project_no','contrib_admin','project_archive','bid','home_manage','leave_cert']::text[]
$f$;

-- 번호 모양 {prefix, pad} — config LEAVE_CERT 를 sysbar syncAppSettings 가 복사
alter table public.app_settings add column if not exists leave_cert jsonb;

create table if not exists public.leave_certs (
  id             uuid primary key default gen_random_uuid(),
  year           integer not null,                       -- 발급한 해(번호의 해)
  seq            integer not null,
  cert_no        text not null unique,
  kind           text not null check (kind in ('single', 'year')),
  user_id        uuid not null references public.users(id),
  leave_id       uuid references public.leave_requests(id),   -- single 만
  use_year       integer not null,                       -- 연차를 쓴 해
  content        jsonb not null,                         -- 발급 당시 내용 그대로(다시 내려받기는 이것으로)
  issued_on      date not null,
  issued_at      timestamptz not null default now(),
  issued_by      uuid not null references public.users(id),
  issued_by_name text not null,
  unique (year, seq)
);
create index if not exists leave_certs_user_idx on public.leave_certs (user_id, issued_at desc);
create index if not exists leave_certs_by_idx on public.leave_certs (issued_by);
alter table public.leave_certs enable row level security;
revoke all on public.leave_certs from public, anon, authenticated;
grant select on public.leave_certs to authenticated;     -- 쓰기는 함수로만, 고치기·지우기 없음
drop policy if exists leave_certs_select on public.leave_certs;
create policy leave_certs_select on public.leave_certs for select to authenticated using (
  (select public.has_perm('leave_cert'))
  or ((select public.is_internal_staff()) and (select public.get_my_user_id()) in (user_id, issued_by)));

-- 한 건의 내용(사용·사유·결재). 결재자는 audit_logs 에서 찾되 본인이 남긴 줄과 결재 자격이 없는 사람이 남긴 줄은 쓰지 않는다.
create or replace function public.leave_cert_item(p_leave uuid) returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select jsonb_build_object(
    'id', l.id, 'type', l.type, 'start', l.start_date, 'end', coalesce(l.end_date, l.start_date),
    'from', to_char(l.start_time, 'HH24:MI'), 'to', to_char(l.end_time, 'HH24:MI'),
    'days', l.days, 'reason', nullif(btrim(l.reason), ''), 'retro', coalesce(l.is_retroactive, false),
    'applied_at', to_char(l.created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'first', (
      select jsonb_build_object('name', u.name, 'position', u.position, 'role', u.role, 'at', to_char(a.created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
        from public.audit_logs a join public.users u on u.id = a.user_id
       where a.target_id = l.id and a.action = '1차승인' and a.user_id <> l.user_id
         and (u.role in ('manager', 'admin') or public.perm_for_user(u.id, 'leave_approve'))
       order by a.created_at limit 1),
    'final', (
      select jsonb_build_object('name', u.name, 'position', u.position, 'role', u.role, 'at', to_char(a.created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
        from public.audit_logs a join public.users u on u.id = a.user_id
       where a.target_id = l.id and a.action in ('최종승인', '관리자직접승인') and a.user_id <> l.user_id
         and (u.role = 'admin' or public.perm_for_user(u.id, 'leave_approve'))
       order by a.created_at limit 1))
  from public.leave_requests l where l.id = p_leave
$f$;
revoke all on function public.leave_cert_item(uuid) from public, anon, authenticated;

-- 발급. single = 신청 한 건, year = 한 사람의 한 해 연차(공가 제외). 같은 사람이 같은 날 같은 내용을 다시 누르면 새 번호 없이 그대로 돌려준다.
create or replace function public.leave_cert_issue(p_kind text, p_leave uuid default null, p_user uuid default null, p_year integer default null)
returns public.leave_certs language plpgsql security definer set search_path to 'public' as $f$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_yr integer := extract(year from v_today)::integer;
  v_me uuid := public.get_my_user_id();
  v_user uuid; v_use integer; v_items jsonb; v_content jsonb; v_set jsonb; v_seq integer; v_row public.leave_certs; l public.leave_requests;
begin
  if not public.is_internal_staff() then raise exception '확인서를 발급할 권한이 없습니다.' using errcode = '42501'; end if;
  if p_kind = 'single' then
    select * into l from public.leave_requests where id = p_leave;
    v_user := l.user_id;
  elsif p_kind = 'year' then
    v_user := p_user;
  else
    raise exception '확인서 종류가 올바르지 않습니다.' using errcode = '22023';
  end if;
  if v_user is distinct from v_me and not public.has_perm('leave_cert') then
    raise exception '다른 직원의 확인서는 발급할 수 없습니다.' using errcode = '42501';
  end if;
  if v_user is null then raise exception '연차 기록을 찾을 수 없습니다.' using errcode = '22023'; end if;

  if p_kind = 'single' then
    if l.status <> 'approved' or coalesce(l.end_date, l.start_date) >= v_today then
      raise exception '승인이 끝나고 사용일이 지난 연차만 확인서를 발급할 수 있습니다.' using errcode = '22023';
    end if;
    v_use := extract(year from l.start_date)::integer;
    v_items := jsonb_build_array(public.leave_cert_item(l.id));
  else
    if p_year is null then raise exception '연도를 골라 주세요.' using errcode = '22023'; end if;
    v_use := p_year;
    select jsonb_agg(public.leave_cert_item(q.id) order by q.start_date, q.start_time nulls first, q.id) into v_items
      from public.leave_requests q
     where q.user_id = v_user and q.type = '연차' and q.status = 'approved'
       and extract(year from q.start_date) = p_year and coalesce(q.end_date, q.start_date) < v_today;
    if v_items is null then raise exception '% 년에 사용한 연차가 없습니다.', p_year using errcode = '22023'; end if;
  end if;

  select jsonb_build_object(
      'person', jsonb_build_object('name', u.name, 'position', u.position, 'team', t.name, 'hired', coalesce(u.hire_date, u.join_date)),
      'items', v_items, 'days', (select sum((x ->> 'days')::numeric) from jsonb_array_elements(v_items) x))
    into v_content from public.users u left join public.teams t on t.id = u.team_id where u.id = v_user;

  perform pg_advisory_xact_lock(hashtext('leave_certs_seq'), v_yr);
  select * into v_row from public.leave_certs c
   where c.issued_by = v_me and c.issued_on = v_today and c.user_id = v_user and c.kind = p_kind and c.use_year = v_use
     and c.leave_id is not distinct from (case when p_kind = 'single' then p_leave end) and c.content = v_content
   order by c.seq desc limit 1;
  if found then return v_row; end if;

  select s.leave_cert into v_set from public.app_settings s where s.id = 1;
  select coalesce(max(c.seq), 0) + 1 into v_seq from public.leave_certs c where c.year = v_yr;
  insert into public.leave_certs (year, seq, cert_no, kind, user_id, leave_id, use_year, content, issued_on, issued_by, issued_by_name)
  values (v_yr, v_seq,
    coalesce(nullif(v_set ->> 'prefix', '') || '-', '') || v_yr || '-' || lpad(v_seq::text, greatest(coalesce((v_set ->> 'pad')::integer, 3), length(v_seq::text)), '0'),
    p_kind, v_user, case when p_kind = 'single' then p_leave end, v_use, v_content, v_today, v_me,
    (select u.name from public.users u where u.id = v_me))
  returning * into v_row;
  return v_row;
end $f$;
revoke all on function public.leave_cert_issue(text, uuid, uuid, integer) from public, anon;
grant execute on function public.leave_cert_issue(text, uuid, uuid, integer) to authenticated;

-- 확인서에 찍을 직인 경로: 볼 수 있는 확인서가 있는 사람에게만(그 밖의 도장은 열지 않음)
create or replace function public.leave_cert_seal_path() returns text
language sql stable security definer set search_path to 'public' as $f$
  select case when public.is_internal_staff() and (public.has_perm('leave_cert')
      or exists (select 1 from public.leave_certs c where public.get_my_user_id() in (c.user_id, c.issued_by))) then (
    select s.image_path from public.doc_company_seals s
     where s.kind = '직인' and s.active and s.image_path is not null
     order by s.is_default desc, s.sort_order, s.created_at limit 1) end
$f$;
revoke all on function public.leave_cert_seal_path() from public, anon;
grant execute on function public.leave_cert_seal_path() to authenticated;
drop policy if exists leave_cert_seal_select on storage.objects;
create policy leave_cert_seal_select on storage.objects for select to authenticated
  using (bucket_id = 'seals' and name = (select public.leave_cert_seal_path()));

update public.app_settings set leave_cert = '{"prefix":"연차","pad":3}'::jsonb where id = 1 and leave_cert is null;   -- 첫 값(= config 기본)
commit;
