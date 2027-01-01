-- 전자계약(간편 서명). 새 표 4 · 새 함수 · 새 비공개 보관함 esign · 예약 1 · app_settings 새 칸 1 · 보관함 정책 2.
--   기존 표의 행·기존 정책·기존 함수는 바꾸지 않는다(권한 키 docs_contract 는 이미 있음). 되돌리기 = 03_rollback.sql
--   직원 = 권한 docs_contract(기본 관리팀)만 보고, 쓰기는 함수로만. 직인 찍어 보내기는 관리자만.
--   상대방 = 로그인 없음. Edge Function esign(service_role)만 esign_x_* 를 부른다. 링크 값은 저장하지 않는다(함수가 비밀키로 계산).
begin;
set local lock_timeout = '3s';

alter table public.app_settings add column if not exists esign jsonb;   -- config ESIGN 을 sysbar syncAppSettings 가 복사 {prefix, pad, company, tel, dept}

create table public.esign_settings (
  id           int primary key default 1 check (id = 1),
  enabled      boolean not null default true,
  from_address text not null,
  notify_to    text not null,                    -- 담당자 메일이 비어 있을 때 · 상대가 답장할 때 받는 곳
  origins      text[] not null,
  site_url     text not null,                    -- 서명 화면이 있는 홈페이지 주소(끝에 / 없음)
  function_url text not null,
  daily_cap    int not null default 60 check (daily_cap >= 0),
  tsa_url      text,                             -- 외부 시각 확인(RFC 3161). 비우면 쓰지 않음
  purge_days   int not null default 90 check (purge_days >= 30),
  keep_years   int not null default 3 check (keep_years >= 3)
);
comment on table public.esign_settings is '전자계약 설정 — 서버 전용';

create table public.esign_contracts (
  id            uuid primary key default gen_random_uuid(),
  year          int not null, seq int not null, doc_no text not null unique,
  title         text not null check (char_length(title) between 1 and 200),
  party_name    text not null check (char_length(party_name) between 1 and 100),
  party_biz_no  text check (char_length(party_biz_no) <= 20),
  party_rep     text check (char_length(party_rep) <= 60),          -- 받는 사람
  party_email   text check (char_length(party_email) <= 200),
  party_tel     text check (char_length(party_tel) <= 40),          -- 확인 전화를 걸 원래 아는 번호
  project_id    uuid references public.projects(id) on delete set null,
  vendor_id     uuid references public.vendors(id) on delete set null,
  amount        numeric(15,0) check (amount >= 0),
  start_date    date, end_date date,
  outsourcing   boolean not null default false,
  base_date     date,                                               -- 종이 기본계약서 맺은 날(없으면 null)
  terms_ok      boolean not null default false,                     -- 꼭 들어갈 내용이 있음을 확인
  need          text[] not null default '{biz,bank}' check (need <@ array['biz','bank']),
  grade         text not null default 'basic' check (grade in ('basic','identity','corp')),
  access_hash   text,                                               -- 따로 알려 주는 확인번호(선택)
  days          int not null default 14 check (days between 1 and 90),
  deadline      date,
  status        text not null default 'draft' check (status in ('draft','sent','change','replied','done','recalled')),
  locked        boolean not null default false,
  link_ver      int not null default 0,
  spots         jsonb not null default '[]' check (jsonb_typeof(spots) = 'array'),   -- [{who:'us'|'them', page, x, y, w}] 비율(0~1), 왼쪽 위 기준
  src_path      text, sent_path text, sent_sha text check (sent_sha ~ '^[0-9a-f]{64}$'),
  pages         jsonb not null default '[]',                        -- 「효력 없음」 미리보기 그림 경로
  message       text check (char_length(message) <= 1000),          -- 상대에게 덧붙인 말
  change_note   text check (char_length(change_note) <= 2000),
  reply         jsonb,                                              -- {method, signer, title, is_rep, by_staff, note}
  stamp_path    text, scan_path text,
  files         jsonb not null default '[]',                        -- [{kind:'biz'|'bank'|'proxy'|'mail', path, name}]
  original      text check (original in ('wait','got')),            -- 종이 원본
  checks        jsonb,
  final_path    text, final_sha text check (final_sha ~ '^[0-9a-f]{64}$'), tsa text,
  code_hash     text, code_until timestamptz, code_tries int not null default 0, code_sends int not null default 0, code_sent_at timestamptz,
  access_tries  int not null default 0,
  drop_paths    text[] not null default '{}',                       -- 지울 파일(다시 요청해 쓰지 않게 된 첨부)
  files_state   text not null default 'keep' check (files_state in ('keep','purge','gone')),
  created_by    uuid not null references public.users(id), created_at timestamptz not null default now(),
  sent_by       uuid references public.users(id), sent_at timestamptz,
  opened_at     timestamptz, replied_at timestamptz,
  done_by       uuid references public.users(id), done_at timestamptz,
  closed_at     timestamptz, updated_at timestamptz not null default now(),
  unique (year, seq)
);
create index esign_contracts_status on public.esign_contracts (status, deadline);
create index esign_contracts_project on public.esign_contracts (project_id) where project_id is not null;
create index esign_contracts_vendor on public.esign_contracts (vendor_id) where vendor_id is not null;
create index esign_contracts_by on public.esign_contracts (created_by);

-- 기록: 추가만. 고치기·지우기는 막고, 맺지 않은 계약의 개인정보를 지우는 함수만 칸을 비울 수 있다
create table public.esign_events (
  id          bigint generated always as identity primary key,
  contract_id uuid not null references public.esign_contracts(id),
  at          timestamptz not null default now(),
  kind        text not null,
  actor       text not null check (actor in ('us','them','system')),
  user_id     uuid references public.users(id),
  ip text, ua text,
  detail      jsonb not null default '{}'       -- 등급별 인증 결과도 여기에 {method, provider, name, ref} 공통 모양으로
);
create index esign_events_contract on public.esign_events (contract_id, id);
create function public.esign_events_guard() returns trigger language plpgsql set search_path to 'public' as $f$
begin
  if tg_op = 'UPDATE' and current_setting('esign.purge', true) = old.contract_id::text
     and (new.id, new.contract_id, new.at, new.kind, new.actor) = (old.id, old.contract_id, old.at, old.kind, old.actor) then return new; end if;
  raise exception '전자계약 기록은 고치거나 지울 수 없습니다.' using errcode = '42501';
end $f$;
create trigger esign_events_guard before update or delete on public.esign_events for each row execute function public.esign_events_guard();
create trigger esign_events_guard_all before truncate on public.esign_events for each statement execute function public.esign_events_guard();

-- 보낼 메일(주소·링크는 저장하지 않고 보낼 때 정한다)
create table public.esign_mails (
  id          uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.esign_contracts(id),
  kind        text not null check (kind in ('invite','again','remind','done_them','done_us','replied','change','locked','expired','unsigned')),
  link_ver    int not null,
  created_at  timestamptz not null default now(),
  status      text not null default 'pending' check (status in ('pending','sending','sent','failed','skip')),
  attempts    int not null default 0, rejects int not null default 0,
  next_try_at timestamptz not null default now(),
  sent_at timestamptz, mail_id text, last_error text,
  unique (contract_id, kind, link_ver)
);
create index esign_mails_due on public.esign_mails (next_try_at) where status in ('pending','sending','failed');

alter table public.esign_settings enable row level security;
alter table public.esign_contracts enable row level security;
alter table public.esign_events enable row level security;
alter table public.esign_mails enable row level security;
revoke all on public.esign_settings, public.esign_contracts, public.esign_events, public.esign_mails from public, anon, authenticated, service_role;
grant select on public.esign_settings to service_role;
-- 번호·확인번호 암호값은 직원에게도 보이지 않는다(칸 단위 권한 — 화면은 select 에 칸 이름을 적는다)
grant select (id, year, seq, doc_no, title, party_name, party_biz_no, party_rep, party_email, party_tel, project_id, vendor_id, amount, start_date, end_date,
  outsourcing, base_date, terms_ok, need, grade, days, deadline, status, locked, link_ver, spots, src_path, sent_path, sent_sha, pages, message, change_note, reply,
  stamp_path, scan_path, files, original, checks, final_path, final_sha, files_state, created_by, created_at, sent_by, sent_at, opened_at, replied_at, done_by, done_at, closed_at, updated_at)
  on public.esign_contracts to authenticated;
grant select on public.esign_events to authenticated;
grant select (contract_id, kind, status, created_at, sent_at, last_error) on public.esign_mails to authenticated;
create policy esign_contracts_select on public.esign_contracts for select to authenticated using ((select public.has_perm('docs_contract')));
create policy esign_events_select on public.esign_events for select to authenticated using ((select public.has_perm('docs_contract')));
create policy esign_mails_select on public.esign_mails for select to authenticated using ((select public.has_perm('docs_contract')));

-- ── 안에서만 쓰는 함수 ──
create function public.esign_today() returns date language sql stable set search_path to 'public' as $f$ select (now() at time zone 'Asia/Seoul')::date $f$;
create function public.esign_log(p_id uuid, p_kind text, p_actor text, p_detail jsonb default '{}', p_ip text default null, p_ua text default null) returns void
language sql security definer set search_path to 'public' as $f$
  insert into esign_events (contract_id, kind, actor, user_id, ip, ua, detail)
  values (p_id, p_kind, p_actor, case when p_actor = 'us' then get_my_user_id() end, left(p_ip, 60), left(p_ua, 300), jsonb_strip_nulls(coalesce(p_detail, '{}')))
$f$;
create function public.esign_queue(p_id uuid, p_kind text) returns void language sql security definer set search_path to 'public' as $f$
  insert into esign_mails (contract_id, kind, link_ver) select id, p_kind, link_ver from esign_contracts where id = p_id on conflict do nothing
$f$;
create function public.esign_kick() returns void language plpgsql security definer set search_path to 'public' as $f$
declare u text;
begin
  select function_url into u from esign_settings where id = 1 and enabled;
  if u is not null then
    perform net.http_post(url := u, body := '{"action":"flush"}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 60000);
  end if;
end $f$;
-- 권한 확인 + 그 줄 잠그기
create function public.esign_mine(p_id uuid, p_status text[]) returns public.esign_contracts language plpgsql security definer set search_path to 'public' as $f$
declare c esign_contracts;
begin
  if not has_perm('docs_contract') then raise exception '전자계약을 다룰 권한이 없습니다.' using errcode = '42501'; end if;
  select * into c from esign_contracts where id = p_id for update;
  if c.id is null then raise exception '계약을 찾을 수 없습니다.' using errcode = '22023'; end if;
  if not (c.status = any (p_status)) then raise exception '그사이 계약 상태가 바뀌었습니다. 화면을 새로 고쳐 주세요.' using errcode = '22023'; end if;
  return c;
end $f$;
create function public.esign_path_ok(p_id uuid, p_path text) returns boolean language sql stable security definer set search_path to 'public' as $f$
  select p_path like p_id::text || '/%' and exists (select 1 from storage.objects where bucket_id = 'esign' and name = p_path)
$f$;

-- ── 직원 화면 ──
create function public.esign_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path to 'public' as $f$
declare c esign_contracts; v_set jsonb; y int := extract(year from esign_today())::int; n int; v_id uuid := p_id; r esign_contracts;
begin
  if not has_perm('docs_contract') then raise exception '전자계약을 다룰 권한이 없습니다.' using errcode = '42501'; end if;
  if coalesce(p ->> 'grade', 'basic') <> 'basic' then raise exception '아직 쓸 수 없는 서명 등급입니다.' using errcode = '22023'; end if;
  if coalesce(p ->> 'party_email', '') !~ '^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$' then raise exception '받는 이메일 주소를 확인해 주세요.' using errcode = '22023'; end if;
  if v_id is null then
    perform pg_advisory_xact_lock(hashtext('esign_seq'), y);
    select esign into v_set from app_settings where id = 1;
    select coalesce(max(seq), 0) + 1 into n from esign_contracts where year = y;
    insert into esign_contracts (year, seq, doc_no, title, party_name, created_by)
    values (y, n, coalesce(nullif(v_set ->> 'prefix', ''), '전자') || '-' || y || '-' || lpad(n::text, greatest(coalesce((v_set ->> 'pad')::int, 3), length(n::text)), '0'),
            btrim(p ->> 'title'), btrim(p ->> 'party_name'), get_my_user_id()) returning id into v_id;
    perform esign_log(v_id, 'create', 'us');
  else
    c := esign_mine(v_id, array['draft']);
  end if;
  r := jsonb_populate_record(null::esign_contracts, p);
  if r.src_path is not null and not esign_path_ok(v_id, r.src_path) then raise exception '계약서 파일을 찾을 수 없습니다.' using errcode = '22023'; end if;
  update esign_contracts set title = btrim(r.title), party_name = btrim(r.party_name), party_biz_no = nullif(btrim(r.party_biz_no), ''), party_rep = nullif(btrim(r.party_rep), ''),
    party_email = lower(btrim(r.party_email)), party_tel = nullif(btrim(r.party_tel), ''), project_id = r.project_id, vendor_id = r.vendor_id, amount = r.amount,
    start_date = r.start_date, end_date = r.end_date, outsourcing = coalesce(r.outsourcing, false), base_date = r.base_date, terms_ok = coalesce(r.terms_ok, false),
    need = coalesce(r.need, '{}'), days = coalesce(r.days, 14), spots = coalesce(r.spots, '[]'), src_path = coalesce(r.src_path, src_path), message = nullif(btrim(r.message), ''), updated_at = now()
  where id = v_id;
  return v_id;
end $f$;

create function public.esign_seal_path() returns text language sql stable security definer set search_path to 'public' as $f$
  select case when get_my_role() = 'admin' and has_perm('docs_contract') then (
    select image_path from doc_company_seals where kind = '직인' and active and image_path is not null order by is_default desc, sort_order, created_at limit 1) end
$f$;

create function public.esign_send(p_id uuid, p_sent text, p_sha text, p_pages jsonb, p_access text default null) returns void language plpgsql security definer set search_path to 'public' as $f$
declare c esign_contracts;
begin
  c := esign_mine(p_id, array['draft']);
  if get_my_role() is distinct from 'admin' then raise exception '직인을 찍어 보내는 것은 관리자만 할 수 있습니다.' using errcode = '42501'; end if;
  if c.party_rep is null or c.party_email is null then raise exception '받는 사람과 이메일을 적어 주세요.' using errcode = '22023'; end if;
  if c.outsourcing and not c.terms_ok then raise exception '외주계약에 꼭 들어갈 내용을 확인해 주세요.' using errcode = '22023'; end if;
  if not exists (select 1 from jsonb_array_elements(c.spots) s where s ->> 'who' = 'us') or not exists (select 1 from jsonb_array_elements(c.spots) s where s ->> 'who' = 'them') then
    raise exception '우리 직인 자리와 상대 도장 자리를 정해 주세요.' using errcode = '22023'; end if;
  if not esign_path_ok(p_id, p_sent) or coalesce(p_sha, '') !~ '^[0-9a-f]{64}$' or coalesce(jsonb_array_length(p_pages), 0) = 0
     or exists (select 1 from jsonb_array_elements_text(p_pages) x where not esign_path_ok(p_id, x)) then raise exception '보낼 파일이 모두 올라가지 않았습니다. 다시 눌러 주세요.' using errcode = '22023'; end if;
  if p_access is not null and p_access !~ '^\d{4,8}$' then raise exception '확인번호는 숫자 4~8자리로 적어 주세요.' using errcode = '22023'; end if;
  update esign_contracts set status = 'sent', sent_path = p_sent, sent_sha = p_sha, pages = p_pages, link_ver = 1, deadline = esign_today() + days,
    access_hash = case when p_access is not null then extensions.crypt(p_access, extensions.gen_salt('bf')) end, sent_by = get_my_user_id(), sent_at = now(), updated_at = now() where id = p_id;
  perform esign_log(p_id, 'send', 'us', jsonb_build_object('to', c.party_email, 'sha', p_sha, 'access', p_access is not null));
  perform esign_queue(p_id, 'invite');
  perform esign_kick();
end $f$;

-- 다시 보내기·다시 요청하기: 새 링크(옛 링크는 막힘), 받은 회신이 있으면 쓰지 않게 됨
create function public.esign_resend(p_id uuid, p_days int, p_message text, p_email text default null) returns void language plpgsql security definer set search_path to 'public' as $f$
declare c esign_contracts;
begin
  c := esign_mine(p_id, array['sent','change','replied']);
  if p_days is null or p_days not between 1 and 90 then raise exception '회신 기한을 확인해 주세요.' using errcode = '22023'; end if;
  if p_email is not null and p_email !~ '^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$' then raise exception '받는 이메일 주소를 확인해 주세요.' using errcode = '22023'; end if;
  update esign_contracts set status = 'sent', link_ver = link_ver + 1, deadline = esign_today() + p_days, message = nullif(btrim(p_message), ''), party_email = coalesce(lower(btrim(p_email)), party_email),
    locked = false, code_hash = null, code_until = null, code_tries = 0, code_sends = 0, code_sent_at = null, access_tries = 0, opened_at = null, replied_at = null, change_note = null, original = null,
    drop_paths = drop_paths || array(select f ->> 'path' from jsonb_array_elements(files) f) || array_remove(array[stamp_path, scan_path], null),
    reply = null, stamp_path = null, scan_path = null, files = '[]', updated_at = now() where id = p_id;
  perform esign_log(p_id, 'resend', 'us', jsonb_build_object('to', coalesce(lower(btrim(p_email)), c.party_email), 'message', nullif(btrim(p_message), ''), 'from', c.status));
  perform esign_queue(p_id, 'again');
  perform esign_kick();
end $f$;

create function public.esign_recall(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path to 'public' as $f$
begin
  perform esign_mine(p_id, array['draft','sent','change','replied']);
  update esign_contracts set status = 'recalled', closed_at = now(), code_hash = null, updated_at = now() where id = p_id;
  perform esign_log(p_id, 'recall', 'us', jsonb_build_object('reason', nullif(left(btrim(p_reason), 500), '')));
end $f$;

-- 메일 답장으로 받은 파일을 담당자가 올림
create function public.esign_staff_reply(p_id uuid, p_scan text, p_files jsonb, p_signer text, p_note text) returns void language plpgsql security definer set search_path to 'public' as $f$
declare c esign_contracts;
begin
  c := esign_mine(p_id, array['sent','change']);
  if not esign_path_ok(p_id, p_scan) then raise exception '도장이 찍힌 계약서를 올려 주세요.' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_files, '[]')) f where f ->> 'kind' not in ('biz','bank','proxy','mail') or not esign_path_ok(p_id, f ->> 'path')) then
    raise exception '첨부 파일을 다시 올려 주세요.' using errcode = '22023'; end if;
  update esign_contracts set status = 'replied', replied_at = now(), scan_path = p_scan, files = coalesce(p_files, '[]'), original = 'wait', link_ver = link_ver + 1, code_hash = null,
    reply = jsonb_build_object('method', 'paper', 'by_staff', true, 'signer', nullif(btrim(p_signer), ''), 'note', nullif(left(btrim(p_note), 500), '')), updated_at = now() where id = p_id;
  perform esign_log(p_id, 'staff_reply', 'us', jsonb_build_object('note', nullif(left(btrim(p_note), 500), '')));
end $f$;

-- 첨부 서류 열기: 기록을 남긴 사람만 10분 동안 그 파일을 읽을 수 있다(보관함 정책이 이 기록을 본다)
create function public.esign_view(p_id uuid, p_path text) returns void language plpgsql security definer set search_path to 'public' as $f$
declare k text;
begin
  if not has_perm('docs_contract') then raise exception '전자계약을 다룰 권한이 없습니다.' using errcode = '42501'; end if;
  select f ->> 'kind' into k from esign_contracts c, jsonb_array_elements(c.files) f where c.id = p_id and f ->> 'path' = p_path;
  if k is null then raise exception '파일을 찾을 수 없습니다.' using errcode = '22023'; end if;
  perform esign_log(p_id, 'view_file', 'us', jsonb_build_object('path', p_path, 'kind', k));
end $f$;

create function public.esign_complete(p_id uuid, p_final text, p_sha text, p_checks jsonb) returns void language plpgsql security definer set search_path to 'public' as $f$
declare c esign_contracts; k text; must text[];
begin
  c := esign_mine(p_id, array['replied']);
  must := array['name','phone'] || case when c.need && array['bank'] then array['account'] else '{}'::text[] end || case when c.scan_path is not null then array['paper'] else '{}'::text[] end;
  foreach k in array must loop
    if p_checks -> k is distinct from 'true'::jsonb then raise exception '확인할 것을 모두 확인해 주세요.' using errcode = '22023'; end if;
  end loop;
  if nullif(btrim(p_checks ->> 'how'), '') is null then raise exception '어떻게 확인했는지 적어 주세요.' using errcode = '22023'; end if;
  if not esign_path_ok(p_id, p_final) or coalesce(p_sha, '') !~ '^[0-9a-f]{64}$' then raise exception '완료본이 올라가지 않았습니다. 다시 눌러 주세요.' using errcode = '22023'; end if;
  update esign_contracts set status = 'done', done_by = get_my_user_id(), done_at = now(), closed_at = now(), final_path = p_final, final_sha = p_sha, checks = p_checks, code_hash = null, updated_at = now() where id = p_id;
  perform esign_log(p_id, 'done', 'us', jsonb_build_object('sha', p_sha, 'how', p_checks ->> 'how'));
  perform esign_queue(p_id, 'done_them');
  perform esign_queue(p_id, 'done_us');
  perform esign_kick();
end $f$;

create function public.esign_original_got(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $f$
begin
  perform esign_mine(p_id, array['replied','done']);
  update esign_contracts set original = 'got', updated_at = now() where id = p_id and original = 'wait';
  if found then perform esign_log(p_id, 'original', 'us'); end if;
end $f$;

-- 거래가 끝나고 보관 기간이 지난 계약의 첨부 서류(사업자등록증·통장사본) 지우기. 계약서와 기록은 남는다
create function public.esign_drop_files(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $f$
declare c esign_contracts;
begin
  c := esign_mine(p_id, array['done']);
  if get_my_role() is distinct from 'admin' then raise exception '첨부 서류를 지우는 것은 관리자만 할 수 있습니다.' using errcode = '42501'; end if;
  if coalesce(c.end_date, c.done_at::date) + make_interval(years => (select keep_years from esign_settings where id = 1)) > esign_today() then raise exception '아직 보관 기간이 지나지 않았습니다.' using errcode = '22023'; end if;
  update esign_contracts set files_state = 'purge', updated_at = now() where id = p_id and files_state = 'keep';
  perform esign_log(p_id, 'drop_files', 'us');
  perform esign_kick();
end $f$;

-- 지금 내가 볼 일(메뉴 숫자) = 회신 확인 차례 · 수정 요청 · 잠김 + 관리자는 직인 찍을 차례
create function public.esign_todo() returns int language sql stable security definer set search_path to 'public' as $f$
  select case when has_perm('docs_contract') then (select count(*)::int from esign_contracts
    where status in ('replied','change') or (status = 'sent' and locked) or (status = 'draft' and src_path is not null and get_my_role() = 'admin' and created_by <> get_my_user_id())) else 0 end
$f$;

-- ── 상대방(Edge Function 만) ── 모든 응답은 {state, ...}. state 가 ok 가 아니면 그 까닭
create function public.esign_gate(p_id uuid, p_ver int, p_access text, out c public.esign_contracts, out state text) language plpgsql security definer set search_path to 'public' as $f$
begin
  select * into c from esign_contracts where id = p_id for update;
  state := case when c.id is null or p_ver is distinct from c.link_ver then case when c.status = 'replied' then 'replied' when c.status = 'done' then 'done' else 'old' end
    when c.status in ('recalled','draft') then 'recalled' when c.status = 'done' then 'done' when c.status = 'replied' then 'replied'
    when c.locked then 'locked' when c.deadline < esign_today() then 'expired' else 'ok' end;
  if state = 'ok' and c.access_hash is not null then
    if p_access is null then state := 'access';
    elsif extensions.crypt(p_access, c.access_hash) <> c.access_hash then
      state := 'access_wrong';
      update esign_contracts set access_tries = access_tries + 1, locked = access_tries + 1 >= 5 where id = p_id;
      if c.access_tries + 1 >= 5 then
        state := 'locked'; perform esign_log(p_id, 'lock', 'system', '{"by":"access"}'); perform esign_queue(p_id, 'locked');
      end if;
    end if;
  end if;
end $f$;

create function public.esign_x_open(p_id uuid, p_ver int, p_access text, p_view boolean, p_ip text, p_ua text) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare g record; c esign_contracts; o jsonb;
begin
  select * into g from esign_gate(p_id, p_ver, p_access); c := g.c;
  o := jsonb_build_object('state', g.state);
  if g.state in ('old','recalled') then return o; end if;
  o := o || jsonb_build_object('title', c.title, 'doc_no', c.doc_no, 'deadline', c.deadline, 'party', c.party_name);
  if g.state <> 'ok' then return o; end if;
  o := o || jsonb_build_object('rep', c.party_rep, 'need', to_jsonb(c.need), 'outsourcing', c.outsourcing, 'message', c.message, 'change_note', c.change_note, 'grade', c.grade,
    'mail', regexp_replace(c.party_email, '^(.).*(@.*)$', '\1***\2'));
  if p_view then
    o := o || jsonb_build_object('pages', c.pages, 'spots', (select coalesce(jsonb_agg(s), '[]') from jsonb_array_elements(c.spots) s where s ->> 'who' = 'them'));
    if c.opened_at is null then update esign_contracts set opened_at = now() where id = p_id; perform esign_log(p_id, 'open', 'them', '{}', p_ip, p_ua); end if;
  end if;
  return o;
end $f$;

create function public.esign_x_print(p_id uuid, p_ver int, p_access text, p_ip text, p_ua text) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare g record;
begin
  select * into g from esign_gate(p_id, p_ver, p_access);
  if g.state <> 'ok' then return jsonb_build_object('state', g.state); end if;
  perform esign_log(p_id, 'print', 'them', '{}', p_ip, p_ua);
  return jsonb_build_object('state', 'ok', 'path', (g.c).sent_path, 'doc_no', (g.c).doc_no);
end $f$;

-- 이메일 번호: 1분에 한 번, 링크 하나에 10번까지. 10분 동안 유효
create function public.esign_x_code(p_id uuid, p_ver int, p_access text, p_hash text, p_ip text, p_ua text) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare g record; c esign_contracts;
begin
  select * into g from esign_gate(p_id, p_ver, p_access); c := g.c;
  if g.state <> 'ok' then return jsonb_build_object('state', g.state); end if;
  if c.code_sent_at > now() - interval '50 seconds' then return '{"state":"wait"}'; end if;
  if c.code_sends >= 10 then return '{"state":"many"}'; end if;
  update esign_contracts set code_hash = p_hash, code_until = now() + interval '10 minutes', code_sends = code_sends + 1, code_sent_at = now() where id = p_id;
  perform esign_log(p_id, 'code_sent', 'them', '{}', p_ip, p_ua);
  return jsonb_build_object('state', 'ok', 'email', c.party_email, 'doc_no', c.doc_no, 'title', c.title, 'n', c.code_sends + 1);
end $f$;

-- p_reply 가 null 이면 번호만 맞춰 본다(파일을 올리기 전). 있으면 같은 번호로 회신까지 한 번에
create function public.esign_x_reply(p_id uuid, p_ver int, p_access text, p_hash text, p_reply jsonb, p_ip text, p_ua text) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare g record; c esign_contracts; m text := p_reply ->> 'method'; n text;
begin
  select * into g from esign_gate(p_id, p_ver, p_access); c := g.c;
  if g.state <> 'ok' then return jsonb_build_object('state', g.state); end if;
  if c.code_hash is null or c.code_until < now() then return '{"state":"code_old"}'; end if;
  if c.code_hash <> p_hash then
    update esign_contracts set code_tries = code_tries + 1, locked = code_tries + 1 >= 5 where id = p_id;
    if c.code_tries + 1 >= 5 then
      perform esign_log(p_id, 'lock', 'system', '{"by":"code"}', p_ip, p_ua); perform esign_queue(p_id, 'locked');
      return '{"state":"locked"}';
    end if;
    return jsonb_build_object('state', 'code_wrong', 'left', 4 - c.code_tries);
  end if;
  if p_reply is null then
    if c.code_until < now() + interval '5 minutes' then update esign_contracts set code_until = now() + interval '5 minutes' where id = p_id; end if;   -- 올리는 동안 끊기지 않게
    return '{"state":"ok"}';
  end if;
  if m is null or m not in ('photo','image','made','drawn','paper') or nullif(btrim(p_reply ->> 'signer'), '') is null or p_reply -> 'agree' is distinct from 'true'::jsonb
     or ((m = 'paper') <> (p_reply ->> 'scan' is not null)) or ((m = 'paper') = (p_reply ->> 'stamp' is not null)) then return '{"state":"bad"}'; end if;
  foreach n in array c.need || case when p_reply -> 'is_rep' = 'true'::jsonb then '{}'::text[] else array['proxy'] end loop
    if not exists (select 1 from jsonb_array_elements(p_reply -> 'files') f where f ->> 'kind' = n) then return '{"state":"bad"}'; end if;
  end loop;
  perform esign_log(p_id, 'verify', 'them', jsonb_build_object('method', 'email_code', 'provider', 'self', 'name', p_reply ->> 'signer', 'grade', c.grade), p_ip, p_ua);
  perform esign_log(p_id, 'consent', 'them', jsonb_build_object('items', p_reply -> 'consent'), p_ip, p_ua);
  update esign_contracts set status = 'replied', replied_at = now(), code_hash = null, stamp_path = p_reply ->> 'stamp', scan_path = p_reply ->> 'scan', files = p_reply -> 'files',
    original = case when m = 'paper' then 'wait' end,
    reply = jsonb_strip_nulls(jsonb_build_object('method', m, 'signer', left(btrim(p_reply ->> 'signer'), 60), 'title', left(btrim(p_reply ->> 'title'), 60), 'is_rep', p_reply -> 'is_rep', 'by_staff', false)),
    updated_at = now() where id = p_id;
  perform esign_log(p_id, 'reply', 'them', jsonb_build_object('method', m, 'files', (select jsonb_agg(f ->> 'kind') from jsonb_array_elements(p_reply -> 'files') f)), p_ip, p_ua);
  perform esign_queue(p_id, 'replied');
  return '{"state":"ok"}';
end $f$;

create function public.esign_x_change(p_id uuid, p_ver int, p_access text, p_note text, p_ip text, p_ua text) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare g record;
begin
  select * into g from esign_gate(p_id, p_ver, p_access);
  if g.state <> 'ok' then return jsonb_build_object('state', g.state); end if;
  if nullif(btrim(p_note), '') is null then return '{"state":"bad"}'; end if;
  if (g.c).status = 'change' then return '{"state":"again"}'; end if;
  update esign_contracts set status = 'change', change_note = left(btrim(p_note), 2000), updated_at = now() where id = p_id;
  perform esign_log(p_id, 'change', 'them', jsonb_build_object('note', left(btrim(p_note), 2000)), p_ip, p_ua);
  perform esign_queue(p_id, 'change');
  return '{"state":"ok"}';
end $f$;

-- 계약서 확인: 파일의 확인값만 받아 같은지 알려 준다(계약 이름·상대는 알려 주지 않음)
create function public.esign_x_verify(p_sha text) returns jsonb language sql stable security definer set search_path to 'public' as $f$
  select coalesce((select jsonb_build_object('state', case when final_sha = p_sha then 'final' else 'sent' end, 'doc_no', doc_no, 'status', status, 'done_at', done_at)
    from esign_contracts where final_sha = p_sha or sent_sha = p_sha order by (final_sha = p_sha) desc nulls last limit 1), '{"state":"none"}')
$f$;

-- ── 메일·정리(Edge Function 과 예약만) ──
create function public.esign_x_claim(p_limit int default 5) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare v_left int; o jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('esign_claim'));
  -- 때가 지난 메일은 보내지 않는다
  update esign_mails m set status = 'skip' from esign_contracts c where c.id = m.contract_id and (m.status in ('pending','failed') or (m.status = 'sending' and m.next_try_at <= now()))
    and ((m.kind in ('invite','again','remind') and (m.link_ver <> c.link_ver or c.status not in ('sent','change')))
      or (m.kind = 'replied' and c.status <> 'replied') or (m.kind in ('change','locked','expired','unsigned') and c.status in ('done','recalled')));
  select daily_cap - (select count(*) from esign_mails where sent_at > now() - interval '1 day' or (status = 'sending' and next_try_at > now())) into v_left from esign_settings where id = 1 and enabled;
  if coalesce(v_left, 0) <= 0 then return '[]'; end if;
  with t as (
    update esign_mails m set status = 'sending', attempts = m.attempts + 1, next_try_at = now() + case when m.attempts < 2 then interval '10 minutes' when m.attempts < 5 then interval '1 hour' else interval '6 hours' end
    where m.id in (select id from esign_mails where status in ('pending','sending','failed') and next_try_at <= now() and attempts < 12 order by created_at limit least(p_limit, v_left)) returning m.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'rejects', t.rejects, 'ver', c.link_ver, 'contract_id', c.id, 'doc_no', c.doc_no, 'title', c.title, 'party', c.party_name, 'rep', c.party_rep,
      'email', c.party_email, 'deadline', c.deadline, 'need', to_jsonb(c.need), 'message', c.message, 'change_note', c.change_note, 'access', c.access_hash is not null, 'method', c.reply ->> 'method', 'signer', c.reply ->> 'signer',
      'sent_path', c.sent_path, 'sent_sha', c.sent_sha, 'final_path', c.final_path, 'final_sha', c.final_sha, 'start_date', c.start_date, 'amount', c.amount, 'has_tsa', c.tsa is not null,
      'owner_id', c.created_by, 'owner_email', (select nullif(btrim(u.email), '') from users u where u.id = c.created_by and u.leave_date is null)) order by t.created_at), '[]')
    into o from t join esign_contracts c on c.id = t.contract_id;
  return o;
end $f$;
create function public.esign_x_mailed(p_id uuid, p_ok boolean, p_mail_id text, p_error text, p_reject boolean default false) returns void language plpgsql security definer set search_path to 'public' as $f$
declare m esign_mails;
begin
  update esign_mails set status = case when p_ok then 'sent' else 'failed' end, sent_at = case when p_ok then now() end, mail_id = p_mail_id, last_error = left(p_error, 200), rejects = rejects + case when p_reject then 1 else 0 end
   where id = p_id returning * into m;
  if p_ok then perform esign_log(m.contract_id, 'mail', 'system', jsonb_build_object('kind', m.kind)); end if;
end $f$;
create function public.esign_x_tsa(p_id uuid, p_tsa text) returns void language sql security definer set search_path to 'public' as $f$
  update esign_contracts set tsa = p_tsa where id = p_id and tsa is null and status = 'done'
$f$;
-- 알림 받을 기기(담당자 + 관리자). leave-push 와 같은 구독을 쓴다
create function public.esign_x_push_targets(p_id uuid) returns jsonb language sql stable security definer set search_path to 'public' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('sub_id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
    from push_subscriptions s join users u on u.id = s.user_id
   where u.leave_date is null and u.id = (select created_by from esign_contracts where id = p_id) and perm_for_user(u.id, 'docs_contract')
$f$;
-- 지울 것: {id, all(폴더째) | paths}. 맺지 않은 계약은 purge_days 뒤 폴더째, 다시 요청해 남은 첨부는 완료 뒤, 보관 기간이 지나 지우기로 한 첨부
create function public.esign_x_purge_due(p_limit int default 10) returns jsonb language sql stable security definer set search_path to 'public' as $f$
  select coalesce(jsonb_agg(x), '[]') from (
    select jsonb_build_object('id', c.id, 'all', c.status <> 'done', 'paths', case when c.status = 'done' then to_jsonb(c.drop_paths || case when c.files_state = 'purge' then array(select f ->> 'path' from jsonb_array_elements(c.files) f) else '{}'::text[] end) end) x
      from esign_contracts c, esign_settings s where s.id = 1 and (
        (c.files_state <> 'gone' and ((c.status = 'recalled' and c.closed_at < now() - make_interval(days => s.purge_days)) or (c.status in ('sent','change') and c.deadline < esign_today() - s.purge_days)))
        or (c.status = 'done' and (c.drop_paths <> '{}' or c.files_state = 'purge')))
     limit p_limit) q
$f$;
create function public.esign_x_purged(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $f$
declare c esign_contracts;
begin
  select * into c from esign_contracts where id = p_id for update;
  -- 그사이 다시 보낸 계약이면 건드리지 않는다
  if c.id is null or not exists (select 1 from jsonb_array_elements(esign_x_purge_due(1000)) x where x ->> 'id' = p_id::text) then return; end if;
  if c.status = 'done' then
    update esign_contracts set drop_paths = '{}', files = case when files_state = 'purge' then '[]' else files end, files_state = case when files_state = 'purge' then 'gone' else files_state end where id = p_id;
  else
    perform set_config('esign.purge', p_id::text, true);
    update esign_events set ip = null, ua = null, detail = '{}' where contract_id = p_id;
    perform set_config('esign.purge', '', true);
    update esign_contracts set status = 'recalled', closed_at = coalesce(closed_at, now()), party_rep = null, party_email = null, party_tel = null, reply = null, change_note = null, message = null, files = '[]', pages = '[]', drop_paths = '{}',
      stamp_path = null, scan_path = null, src_path = null, sent_path = null, access_hash = null, code_hash = null, files_state = 'gone', updated_at = now() where id = p_id;
  end if;
  perform esign_log(p_id, 'purge', 'system');
end $f$;
-- 10분마다: 재안내(기한 3일 전, 낮에만) · 기한 지남 · 일 시작일 지남 → 메일 줄 세우기, 할 일이 있을 때만 함수를 부른다
create function public.esign_tick() returns void language plpgsql security definer set search_path to 'public' as $f$
declare r record; h int := extract(hour from now() at time zone 'Asia/Seoul');
begin
  if h between 9 and 17 then
    for r in select id, deadline, start_date, status, sent_at from esign_contracts where status in ('sent','change','replied') loop
      if r.status = 'sent' and r.deadline between esign_today() and esign_today() + 3 and r.sent_at < now() - interval '2 days' then perform esign_queue(r.id, 'remind'); end if;
      if r.status in ('sent','change') and r.deadline < esign_today() then perform esign_queue(r.id, 'expired'); end if;
      if r.start_date <= esign_today() then perform esign_queue(r.id, 'unsigned'); end if;
    end loop;
  end if;
  if exists (select 1 from esign_mails where status in ('pending','sending','failed') and next_try_at <= now() and attempts < 12) or esign_x_purge_due(1) <> '[]' then perform esign_kick(); end if;
end $f$;

-- 권한: 기본 회수 → 직원 함수는 authenticated, 상대방·메일 함수는 service_role
do $g$ declare f record; begin
  for f in select oid::regprocedure s, proname n from pg_proc where pronamespace = 'public'::regnamespace and proname like 'esign\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
    if f.n like 'esign\_x\_%' then execute format('grant execute on function %s to service_role', f.s);
    elsif f.n in ('esign_save','esign_seal_path','esign_send','esign_resend','esign_recall','esign_staff_reply','esign_view','esign_complete','esign_original_got','esign_drop_files','esign_todo') then
      execute format('grant execute on function %s to authenticated', f.s); end if;
  end loop;
end $g$;

-- ── 보관함: 경로 = 계약 id/파일, 첨부 서류 = 계약 id/att/파일. 덮어쓰기·지우기 정책 없음 ──
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('esign', 'esign', false, 20971520, array['application/pdf','image/png','image/jpeg']);
create function public.esign_can_put(p_name text) returns boolean language sql stable security definer set search_path to 'public' as $f$
  select has_perm('docs_contract') and exists (select 1 from esign_contracts where id::text = split_part(p_name, '/', 1) and status in ('draft','sent','change','replied'))
$f$;
create function public.esign_can_get(p_name text) returns boolean language sql stable security definer set search_path to 'public' as $f$
  select has_perm('docs_contract') and (split_part(p_name, '/', 2) <> 'att' or exists (select 1 from esign_events e
    where e.contract_id::text = split_part(p_name, '/', 1) and e.kind = 'view_file' and e.user_id = get_my_user_id() and e.at > now() - interval '10 minutes' and e.detail ->> 'path' = p_name))
$f$;
revoke all on function public.esign_can_put(text), public.esign_can_get(text) from public, anon;
grant execute on function public.esign_can_put(text), public.esign_can_get(text) to authenticated;
create policy esign_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'esign' and public.esign_can_put(name));
create policy esign_files_select on storage.objects for select to authenticated using (bucket_id = 'esign' and public.esign_can_get(name));
create policy esign_seal_select on storage.objects for select to authenticated using (bucket_id = 'seals' and name = (select public.esign_seal_path()));

-- 회사 값(다른 회사에 납품할 때 이 한 줄만 바꾼다)
insert into public.esign_settings (id, from_address, notify_to, origins, site_url, function_url, tsa_url) values
  (1, 'contact@kwanboeng.com', 'kwanboacc@naver.com', array['https://kwanboeng.com','https://www.kwanboeng.com'], 'https://kwanboeng.com',
   'https://pxtddjilxwomzfsjhmvn.supabase.co/functions/v1/esign', 'https://freetsa.org/tsr');
update public.app_settings set esign = '{"prefix":"전자","pad":3,"company":"(주)관보종합기술단","dept":"관리부","tel":"051) 853-2633"}'::jsonb where id = 1 and esign is null;   -- 첫 값(= config 기본, 이후 화면이 복사)
select cron.schedule('esign-tick', '*/10 * * * *', 'select public.esign_tick()');
commit;
