-- =====================================================================
-- 프로젝트 대화 1차 — DB 적용 (2026-12-12)
-- 작업지시서 「프로젝트 대화 — 공정관리 용역마다 대화방 + NAS 파일 공유」
--
-- 영향 범위
--   새 표    chat_messages(메시지) · chat_reads(읽은 시각) · chat_mutes(방 나가기 = 알림 끔) · chat_prefs(첫 안내 확인)
--            · chat_message_logs(수정·삭제 전 내용 — 관리자만 조회)
--   방       = 공정관리 프로젝트 하나(projects.id). 방 표는 따로 없다 — 용역이 있으면 방이 있다(새 용역도 자동).
--   참여자   = projects.pm_id + project_members(협력업체 역할 제외). 비참여 직원이 글을 쓰면 project_members 에
--            role 'chat'(대화 참여)으로 같은 트랜잭션에서 추가(작업지시서 결정 3 + 2026-12-12 승우 결정 (나)).
--   바뀌는 기존 객체(스냅샷 01_snapshot.sql)
--     · project_members_role_check — 'chat' 추가
--     · my_project_ids() · my_project_peer_ids() — role 'chat' 행 제외. 직원은 정책의 is_internal_staff() 로 이미 통과하므로
--       직원 결과는 같고, 'chat' 행이 지금 0개라 협력업체 결과도 같다(적용 전후 동치 확인 = 04_test.sql 앞부분).
--     · project_members_select 정책 — 협력업체에게 'chat' 행을 보이지 않음(지금 0행 → 결과 같음)
--     · app_settings.chat 칸 추가 — 화면 config.js CHAT 을 sysbar syncAppSettings 가 복사(enabled·push·preview·due_days)
--   시스템 소식(회색 한 줄, 알림 없음) 트리거: projects · project_members · project_events · weekly_reports · change_logs · doc_issue_logs
--     · 금액은 넣지 않는다(계약 금액은 수금관리 권한 정보 — change_logs 의 값은 읽지 않고 종류만)
--     · 유지보수 스크립트는 set local kbsys.chat_quiet = 'on' 으로 소식을 끌 수 있다
--   알림     chat_messages(글·파일) → pg_net → Edge Function chat-push. app_settings.chat.push 가 true 일 때만
--            (3.0.0 공개 전에는 false — 시험 글이 직원 휴대폰으로 나가지 않게). 토큰·주소 = 연차 알림의 Vault 값을 그대로 씀
--            (leave_push_token, leave_push_url 의 /leave-push → /chat-push). 새 비밀값 없음.
--   예약     pg_cron chat-due — 매일 23:07 UTC(= 08:07 KST) 준공 기한 D-7·D-1(app_settings.chat.due_days) 소식
--   Realtime supabase_realtime 에 chat_messages 추가(RLS 그대로 — 직원만 받음)
-- 되돌리기 = 03_rollback.sql, 시험 = 04_test.sql(전부 롤백되는 구조)
-- =====================================================================

-- ── 0. 참여인원 역할 'chat' ─────────────────────────────────────────
alter table public.project_members drop constraint project_members_role_check;
alter table public.project_members add constraint project_members_role_check
  check (role = any (array['pm'::text, 'support'::text, 'contractor'::text, 'chat'::text]));

create or replace function public.my_project_ids()
 returns setof uuid
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  -- 2026-12-12: 'chat'(대화 참여) 행은 용역 접근 권한을 주지 않는다
  select m.project_id from public.project_members m join public.users u on u.id = m.user_id
   where u.auth_id = auth.uid() and public.is_active_user() and m.role <> 'chat'
  union
  select p.id from public.projects p join public.users u on u.id = p.pm_id
   where u.auth_id = auth.uid() and public.is_active_user()
$function$;

create or replace function public.my_project_peer_ids()
 returns setof uuid
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  -- 2026-12-12: 'chat'(대화 참여) 행은 협력업체에게 동료로 보이지 않는다
  select m.user_id from public.project_members m where m.project_id in (select public.my_project_ids()) and m.role <> 'chat'
  union
  select p.pm_id from public.projects p where p.id in (select public.my_project_ids()) and p.pm_id is not null
  union
  select u.id from public.users u where u.auth_id = auth.uid() and public.is_active_user()
$function$;

drop policy project_members_select on public.project_members;
create policy project_members_select on public.project_members for select to authenticated
  using ((select public.is_internal_staff()) or (project_id in (select public.my_project_ids()) and role <> 'chat'));

-- ── 1. 설정 (config.js CHAT → sysbar syncAppSettings 가 복사. 공개 전 기본 = 알림 꺼짐) ──
alter table public.app_settings add column if not exists chat jsonb;
insert into public.app_settings (id, chat)
values (1, '{"enabled": false, "push": false, "preview": true, "due_days": [7, 1]}'::jsonb)
on conflict (id) do update set chat = coalesce(public.app_settings.chat, excluded.chat);

-- ── 2. 표 ───────────────────────────────────────────────────────────
create table public.chat_messages (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,   -- 방 = 용역(용역을 지우면 대화도 — 주간보고·변경이력과 같음)
  author_id   uuid references public.users(id),                                 -- 시스템 소식 = null
  author_name text,                                                              -- 트리거가 채움(그때 이름)
  kind        text not null check (kind in ('text', 'file', 'system')),
  body        text not null default '' check (char_length(body) <= 4000),
  reply_to    uuid references public.chat_messages(id) on delete set null,
  mentions    uuid[] not null default '{}',
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  sys_type    text,                                                              -- 시스템 소식 종류(status · pm · due …)
  sys_data    jsonb,
  edited_at   timestamptz,
  deleted     boolean not null default false,
  deleted_at  timestamptz,
  deleted_by  uuid references public.users(id),
  created_at  timestamptz not null default clock_timestamp(),
  constraint chat_messages_author_chk check (
    (kind = 'system' and author_id is null and sys_type is not null) or (kind <> 'system' and author_id is not null))
);
create index chat_messages_proj_time on public.chat_messages (project_id, created_at desc);
create index chat_messages_mentions on public.chat_messages using gin (mentions);
create index chat_messages_sys on public.chat_messages (project_id, sys_type) where kind = 'system';
comment on table public.chat_messages is '프로젝트 대화 메시지(방 = 공정관리 용역). 파일은 NAS 경로만(attachments), Storage 에 올리지 않음.';

create table public.chat_reads (
  project_id   uuid not null references public.projects(id) on delete cascade,
  user_id      uuid not null references public.users(id),
  last_read_at timestamptz not null,
  updated_at   timestamptz not null default now(),
  primary key (project_id, user_id)
);
create table public.chat_mutes (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id    uuid not null references public.users(id),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create table public.chat_prefs (
  user_id       uuid primary key references public.users(id),
  notice_ack_at timestamptz,
  updated_at    timestamptz not null default now()
);
create table public.chat_message_logs (
  id              bigint generated always as identity primary key,
  message_id      uuid not null references public.chat_messages(id) on delete cascade,
  project_id      uuid not null,
  action          text not null check (action in ('edit', 'delete')),
  old_body        text,
  old_attachments jsonb,
  acted_by        uuid references public.users(id),
  acted_at        timestamptz not null default now()
);

alter table public.chat_messages     enable row level security;
alter table public.chat_reads        enable row level security;
alter table public.chat_mutes        enable row level security;
alter table public.chat_prefs        enable row level security;
alter table public.chat_message_logs enable row level security;

-- 직원(활성 + 협력업체 아님)만 읽고 쓴다. 수정·삭제는 함수로만(표에 UPDATE·DELETE 권한 없음)
create policy chat_messages_select on public.chat_messages for select to authenticated
  using ((select public.is_internal_staff()));
create policy chat_messages_insert on public.chat_messages for insert to authenticated
  with check ((select public.is_internal_staff()) and kind in ('text', 'file') and author_id = (select public.get_my_user_id()));
create policy chat_reads_select on public.chat_reads for select to authenticated
  using (user_id = (select public.get_my_user_id()));
create policy chat_mutes_select on public.chat_mutes for select to authenticated
  using (user_id = (select public.get_my_user_id()));
create policy chat_prefs_select on public.chat_prefs for select to authenticated
  using (user_id = (select public.get_my_user_id()));
-- 수정·삭제 전 내용 = 관리자 고정 규칙(관리자만 삭제할 수 있는 것과 같은 판정)
create policy chat_message_logs_select on public.chat_message_logs for select to authenticated
  using ((select public.is_active_user()) and (select public.get_my_role()) = 'admin');

revoke all on public.chat_messages, public.chat_reads, public.chat_mutes, public.chat_prefs, public.chat_message_logs from anon, authenticated;
grant select on public.chat_messages, public.chat_reads, public.chat_mutes, public.chat_prefs, public.chat_message_logs to authenticated;
-- 쓰는 사람·시각·시스템 칸은 트리거가 채운다 — 화면이 넣을 수 있는 칸만
grant insert (project_id, kind, body, reply_to, mentions, attachments) on public.chat_messages to authenticated;

-- ── 3. 공통 함수 ────────────────────────────────────────────────────
-- 대화를 쓸 수 있는 사람(활성 + 협력업체 아님) — 알림 대상·멘션 판정
create or replace function public.chat_user_ok(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select u.auth_id is not null and u.role <> 'contractor'
       and not coalesce(u.must_change_pw, false) and not coalesce(u.must_change_id, false)
       and (u.leave_date is null or u.leave_date >= (now() at time zone 'Asia/Seoul')::date)
      from public.users u where u.id = p_user), false)
$$;

create or replace function public.chat_uname(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select u.name from public.users u where u.id = p_user
$$;

-- 화면 권한으로 도는 저장 트리거용: 내 이름만(남의 이름은 묻지 못함)
create or replace function public.chat_my_name()
returns text language sql stable security definer set search_path = public as $$
  select u.name from public.users u where u.auth_id = auth.uid() limit 1
$$;

-- 화면 권한으로 도는 저장 트리거용: 멘션 정리(중복·본인·대화를 못 쓰는 사람 빼기, 30명까지). 직원이 아니면 빈 배열
create or replace function public.chat_mentions_clean(p uuid[])
returns uuid[] language sql stable security definer set search_path = public as $$
  select case when not public.is_internal_staff() then '{}'::uuid[] else coalesce(array(
    select d.x from (select distinct unnest(coalesce(p, '{}'::uuid[])) as x) d
     where d.x is distinct from public.get_my_user_id() and public.chat_user_ok(d.x) order by d.x limit 30), '{}'::uuid[]) end
$$;

-- 참여자 = PM + 참여인원(협력업체 역할 제외) 중 대화를 쓸 수 있는 사람
create or replace function public.chat_participant_ids(p_project uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select x.uid from (
    select p.pm_id as uid from public.projects p where p.id = p_project and p.pm_id is not null
    union
    select m.user_id from public.project_members m where m.project_id = p_project and m.role <> 'contractor' and m.user_id is not null
  ) x where public.chat_user_ok(x.uid)
$$;

-- 첨부 정보 정리: [{name, orig, path, kind file|folder, size, count}] 최대 50개. 경로는 \\서버\… 또는 X:\… 모양만
create or replace function public.chat_attach_clean(p jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare
  e jsonb; o jsonb := '[]'::jsonb; n int := 0;
  v_name text; v_path text; v_orig text; v_kind text; v_size numeric; v_count numeric;
  bs text := chr(92);
begin
  if p is null or jsonb_typeof(p) <> 'array' then return '[]'::jsonb; end if;
  for e in select value from jsonb_array_elements(p) loop
    n := n + 1;
    if n > 50 then raise exception '첨부는 한 번에 50개까지입니다.' using errcode = '22023'; end if;
    if jsonb_typeof(e) <> 'object' then raise exception '첨부 정보가 올바르지 않습니다.' using errcode = '22023'; end if;
    v_name := btrim(coalesce(e->>'name', ''));
    v_path := btrim(coalesce(e->>'path', ''));
    v_orig := nullif(btrim(coalesce(e->>'orig', '')), '');
    v_kind := coalesce(e->>'kind', 'file');
    if v_name = '' or v_path = '' or char_length(v_name) > 255 or char_length(v_path) > 1000 or char_length(coalesce(v_orig, '')) > 255
       or v_name ~ '[[:cntrl:]]' or v_path ~ '[[:cntrl:]]' or coalesce(v_orig, '') ~ '[[:cntrl:]]'
       or v_kind not in ('file', 'folder')
       or not (left(v_path, 2) = bs || bs or v_path ~ ('^[A-Za-z]:' || bs || bs)) then
      raise exception '첨부 정보가 올바르지 않습니다.' using errcode = '22023';
    end if;
    v_size  := case when jsonb_typeof(e->'size')  = 'number' then (e->>'size')::numeric end;
    v_count := case when jsonb_typeof(e->'count') = 'number' then (e->>'count')::numeric end;
    o := o || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'name', v_name, 'orig', v_orig, 'path', v_path, 'kind', v_kind,
      'size',  case when v_size  >= 0 then floor(v_size)  end,
      'count', case when v_count >= 0 then floor(v_count) end)));
  end loop;
  return o;
end $$;

-- 글쓴이를 참여인원(대화 참여)으로 — 본인만. PM 이거나 이미 참여인원이면 그대로
create or replace function public.chat_join(p_project uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or p_user is distinct from public.get_my_user_id() or not public.is_internal_staff() then return; end if;
  if exists (select 1 from public.projects p where p.id = p_project and p.pm_id = p_user) then return; end if;
  insert into public.project_members (project_id, user_id, role) values (p_project, p_user, 'chat')
  on conflict (project_id, user_id) do nothing;
end $$;

-- 시스템 소식 한 줄(소유자 권한). 실패해도 원래 저장은 막지 않는다. kbsys.chat_quiet = 'on' 이면 쓰지 않음
create or replace function public.chat_sys(p_project uuid, p_type text, p_body text, p_data jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_project is null or p_body is null or btrim(p_body) = '' then return; end if;
  if coalesce(current_setting('kbsys.chat_quiet', true), '') = 'on' then return; end if;
  if not exists (select 1 from public.projects p where p.id = p_project) then return; end if;   -- 용역 삭제 중(연쇄 삭제)
  begin
    insert into public.chat_messages (project_id, kind, body, sys_type, sys_data)
    values (p_project, 'system', left(p_body, 4000), p_type,
            coalesce(p_data, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('actor', public.get_my_user_id())));
  exception when others then
    raise warning 'chat_sys 실패(원래 저장은 그대로): %', sqlerrm;
  end;
end $$;

create or replace function public.chat_by(p_name text)
returns text language sql immutable set search_path = public as $$
  select case when p_name is null or btrim(p_name) = '' then '' else ' · ' || p_name end
$$;

create or replace function public.chat_pm_text(p_pm uuid, p_ext text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(public.chat_uname(p_pm), case when p_ext is not null then p_ext || '(외부)' end)
$$;

create or replace function public.chat_role_text(p_role text)
returns text language sql immutable set search_path = public as $$
  select case p_role when 'pm' then 'PM' when 'support' then '서포트' when 'contractor' then '기술지원' when 'chat' then '대화 참여' else coalesce(p_role, '') end
$$;

create or replace function public.chat_period(p_s date, p_e date)
returns text language sql immutable set search_path = public as $$
  select coalesce(to_char(p_s, 'YYYY-MM-DD'), '—') || ' ~ ' || coalesce(to_char(p_e, 'YYYY-MM-DD'), '—')
$$;

-- ── 4. 메시지 저장 트리거 ───────────────────────────────────────────
-- 화면(로그인 사용자)이 넣을 때: 쓴 사람·시각을 서버가 정하고, 비참여 직원이면 참여인원(대화 참여)으로 추가.
-- SECURITY INVOKER — current_user 로 화면(authenticated)과 소유자 권한 함수(시스템 소식)를 가른다.
create or replace function public.chat_messages_before_ins()
returns trigger language plpgsql set search_path = public as $$
declare v_me uuid;
begin
  if current_user in ('authenticated', 'anon') then
    if new.kind is null or new.kind not in ('text', 'file') then
      raise exception '시스템 소식은 직접 쓸 수 없습니다.' using errcode = '42501';
    end if;
    v_me := public.get_my_user_id();
    if v_me is null or not public.is_internal_staff() then
      raise exception '프로젝트 대화는 직원만 쓸 수 있습니다.' using errcode = '42501';
    end if;
    new.author_id := v_me;
    new.author_name := public.chat_my_name();
    new.body := btrim(regexp_replace(coalesce(new.body, ''), E'\r\n?', E'\n', 'g'), E' \t\n');
    if char_length(new.body) > 4000 then raise exception '메시지는 4000자까지 쓸 수 있습니다.' using errcode = '22023'; end if;
    if new.kind = 'text' then
      if new.body = '' then raise exception '내용을 입력해 주세요.' using errcode = '22023'; end if;
      new.attachments := '[]'::jsonb;
    else
      new.attachments := public.chat_attach_clean(new.attachments);
      if jsonb_array_length(new.attachments) = 0 then raise exception '첨부할 파일이 없습니다.' using errcode = '22023'; end if;
    end if;
    if new.reply_to is not null and not exists (
         select 1 from public.chat_messages c where c.id = new.reply_to and c.project_id = new.project_id) then
      raise exception '답장할 메시지를 찾을 수 없습니다.' using errcode = '22023';
    end if;
    new.mentions := public.chat_mentions_clean(new.mentions);
    new.sys_type := null; new.sys_data := null; new.edited_at := null;
    new.deleted := false; new.deleted_at := null; new.deleted_by := null;
    perform public.chat_join(new.project_id, v_me);   -- 참여인원 추가(그 소식 줄이 이 글보다 앞에 오도록 시각은 아래에서)
    new.created_at := clock_timestamp();
  else
    if new.kind = 'system' then new.author_id := null; new.author_name := null; end if;
    new.created_at := coalesce(new.created_at, clock_timestamp());
  end if;
  return new;
end $$;
create trigger chat_messages_before_ins before insert on public.chat_messages
  for each row execute function public.chat_messages_before_ins();

-- 웹 푸시(휴대폰 앱): 참여자(나간 사람·글쓴이 제외) + 멘션 대상. 시스템 소식은 보내지 않음. 공개 전에는 꺼짐
create or replace function public.chat_push_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_url text; v_tok text;
begin
  if new.kind not in ('text', 'file') then return null; end if;
  begin
    if not coalesce((select (s.chat->>'push')::boolean from public.app_settings s where s.id = 1), false) then return null; end if;
    if not exists (select 1 from public.push_subscriptions) then return null; end if;
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'leave_push_url';
    select decrypted_secret into v_tok from vault.decrypted_secrets where name = 'leave_push_token';
    if v_url is null or v_tok is null then return null; end if;
    v_url := regexp_replace(v_url, '/leave-push/?$', '/chat-push');
    if v_url !~ '/chat-push$' then return null; end if;
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('action', 'chat', 'message_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-token', v_tok),
      timeout_milliseconds := 10000);
  exception when others then
    raise warning 'chat_push_notify 실패(메시지 저장은 그대로): %', sqlerrm;
  end;
  return null;
end $$;
create trigger chat_messages_push after insert on public.chat_messages
  for each row execute function public.chat_push_notify();

-- ── 5. 화면이 부르는 함수 ───────────────────────────────────────────
-- 방 목록: 모든 용역 + 내 참여 여부·나감·읽은 시각·마지막 글(시스템 소식 제외)·안 읽은 수(참여 중인 방만)·멘션 수
create or replace function public.chat_room_list()
returns table (
  project_id uuid, name text, mgmt_no text, status text, category text, pm_id uuid, pm_external_name text, end_date date,
  my_role text, is_member boolean, muted boolean, last_read_at timestamptz,
  last_id uuid, last_at timestamptz, last_kind text, last_author text, last_body text,
  unread integer, mentions integer)
language sql stable security definer set search_path = public as $$
  with me as (
    select public.get_my_user_id() as id where public.is_internal_staff()
  ), base as (
    select p.*, me.id as me_id,
           case when p.pm_id = me.id then 'pm' else (select m.role from public.project_members m
                                                       where m.project_id = p.id and m.user_id = me.id and m.role <> 'contractor') end as my_role,
           (select r.last_read_at from public.chat_reads r where r.project_id = p.id and r.user_id = me.id) as rd,
           exists (select 1 from public.chat_mutes x where x.project_id = p.id and x.user_id = me.id) as is_muted
      from public.projects p cross join me
  )
  select b.id, b.name, b.mgmt_no, b.status, b.category, b.pm_id, b.pm_external_name, b.end_date,
         b.my_role, b.my_role is not null, b.is_muted, b.rd,
         lm.id, lm.created_at, lm.kind, lm.author_name,
         case when lm.id is null then null
              when lm.deleted then '삭제된 메시지'
              when lm.kind = 'file' then left('📎 ' || coalesce((select string_agg(a.value->>'name', ', ') from jsonb_array_elements(lm.attachments) as a(value)), '파일')
                                         || case when lm.body <> '' then ' — ' || lm.body else '' end, 80)
              else left(lm.body, 80) end,
         case when b.my_role is not null and not b.is_muted then
           (select count(*)::int from (select 1 from public.chat_messages c
              where c.project_id = b.id and c.kind in ('text', 'file') and not c.deleted
                and c.author_id is distinct from b.me_id and c.created_at > coalesce(b.rd, '-infinity'::timestamptz) limit 100) z)
         else 0 end,
         (select count(*)::int from public.chat_messages c
           where c.project_id = b.id and c.mentions @> array[b.me_id] and not c.deleted
             and c.created_at > coalesce(b.rd, '-infinity'::timestamptz))
    from base b
    left join lateral (select c.id, c.created_at, c.kind, c.author_name, c.body, c.attachments, c.deleted
                         from public.chat_messages c
                        where c.project_id = b.id and c.kind in ('text', 'file')
                        order by c.created_at desc limit 1) lm on true
$$;

-- 안 읽은 수(왼쪽 메뉴·홈·트레이 알림): total = 참여 중인 방의 안 읽은 글 + 그 밖 방의 나를 부른 글
create or replace function public.chat_unread_counts()
returns jsonb language sql stable security definer set search_path = public as $$
  with r as (select * from public.chat_room_list() x where x.unread > 0 or x.mentions > 0)
  select jsonb_build_object(
    'total',    coalesce((select sum(case when r.is_member and not r.muted then r.unread else r.mentions end) from r), 0),
    'mentions', coalesce((select sum(r.mentions) from r), 0),
    'rooms',    coalesce((select jsonb_agg(jsonb_build_object(
                    'p', r.project_id, 'u', r.unread, 'm', r.mentions, 'n', r.name, 'no', r.mgmt_no,
                    'a', r.last_author, 'b', r.last_body, 'at', r.last_at, 'mb', r.is_member and not r.muted)
                    order by r.last_at desc nulls last) from r), '[]'::jsonb))
$$;

create or replace function public.chat_mark_read(p_project uuid, p_upto timestamptz default null)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.get_my_user_id(); v_at timestamptz;
begin
  if v_me is null or not public.is_internal_staff() then raise exception '권한이 없습니다.' using errcode = '42501'; end if;
  if not exists (select 1 from public.projects p where p.id = p_project) then raise exception '용역을 찾을 수 없습니다.' using errcode = 'P0002'; end if;
  v_at := least(coalesce(p_upto, clock_timestamp()), clock_timestamp());   -- 메시지 시각(clock_timestamp)과 같은 기준
  insert into public.chat_reads (project_id, user_id, last_read_at, updated_at) values (p_project, v_me, v_at, now())
  on conflict (project_id, user_id) do update
    set last_read_at = greatest(public.chat_reads.last_read_at, excluded.last_read_at), updated_at = now()
  returning last_read_at into v_at;
  return v_at;
end $$;

-- 방 나가기 = 알림만 끔(참여인원에서는 빼지 않음). 멘션은 계속 알림
create or replace function public.chat_set_mute(p_project uuid, p_mute boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.get_my_user_id();
begin
  if v_me is null or not public.is_internal_staff() then raise exception '권한이 없습니다.' using errcode = '42501'; end if;
  if not exists (select 1 from public.projects p where p.id = p_project) then raise exception '용역을 찾을 수 없습니다.' using errcode = 'P0002'; end if;
  if coalesce(p_mute, false) then
    insert into public.chat_mutes (project_id, user_id) values (p_project, v_me) on conflict do nothing;
  else
    delete from public.chat_mutes where project_id = p_project and user_id = v_me;
  end if;
  return coalesce(p_mute, false);
end $$;

-- 첫 안내 확인(계정에 한 번)
create or replace function public.chat_notice_ack()
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.get_my_user_id(); v_at timestamptz;
begin
  if v_me is null or not public.is_internal_staff() then raise exception '권한이 없습니다.' using errcode = '42501'; end if;
  insert into public.chat_prefs (user_id, notice_ack_at, updated_at) values (v_me, now(), now())
  on conflict (user_id) do update set notice_ack_at = coalesce(public.chat_prefs.notice_ack_at, excluded.notice_ack_at), updated_at = now()
  returning notice_ack_at into v_at;
  return v_at;
end $$;

-- 본인 글 수정(글 메시지만). 전 내용은 chat_message_logs
create or replace function public.chat_edit(p_id uuid, p_body text)
returns public.chat_messages language plpgsql security definer set search_path = public as $$
declare m public.chat_messages; v_me uuid := public.get_my_user_id(); v_body text;
begin
  if v_me is null or not public.is_internal_staff() then raise exception '권한이 없습니다.' using errcode = '42501'; end if;
  select * into m from public.chat_messages where id = p_id for update;
  if not found then raise exception '메시지를 찾을 수 없습니다.' using errcode = 'P0002'; end if;
  if m.author_id is distinct from v_me then raise exception '본인 글만 고칠 수 있습니다.' using errcode = '42501'; end if;
  if m.kind <> 'text' or m.deleted then raise exception '고칠 수 없는 메시지입니다.' using errcode = '22023'; end if;
  v_body := btrim(regexp_replace(coalesce(p_body, ''), E'\r\n?', E'\n', 'g'), E' \t\n');
  if v_body = '' then raise exception '내용을 입력해 주세요.' using errcode = '22023'; end if;
  if char_length(v_body) > 4000 then raise exception '메시지는 4000자까지 쓸 수 있습니다.' using errcode = '22023'; end if;
  if v_body = m.body then return m; end if;
  insert into public.chat_message_logs (message_id, project_id, action, old_body, old_attachments, acted_by)
  values (m.id, m.project_id, 'edit', m.body, m.attachments, v_me);
  update public.chat_messages set body = v_body, edited_at = now() where id = p_id returning * into m;
  return m;
end $$;

-- 삭제 = 본인 글, 관리자는 누구 글이든. 「삭제된 메시지」로 남김(내용은 chat_message_logs 로). NAS 파일은 지우지 않는다
create or replace function public.chat_delete(p_id uuid)
returns public.chat_messages language plpgsql security definer set search_path = public as $$
declare m public.chat_messages; v_me uuid := public.get_my_user_id(); v_admin boolean;
begin
  if v_me is null or not public.is_internal_staff() then raise exception '권한이 없습니다.' using errcode = '42501'; end if;
  select * into m from public.chat_messages where id = p_id for update;
  if not found then raise exception '메시지를 찾을 수 없습니다.' using errcode = 'P0002'; end if;
  if m.kind = 'system' then raise exception '시스템 소식은 지울 수 없습니다.' using errcode = '42501'; end if;
  if m.deleted then return m; end if;
  v_admin := coalesce((select u.role = 'admin' from public.users u where u.id = v_me), false);
  if m.author_id is distinct from v_me and not v_admin then raise exception '본인 글만 지울 수 있습니다.' using errcode = '42501'; end if;
  insert into public.chat_message_logs (message_id, project_id, action, old_body, old_attachments, acted_by)
  values (m.id, m.project_id, 'delete', m.body, m.attachments, v_me);
  update public.chat_messages
     set deleted = true, deleted_at = now(), deleted_by = v_me, body = '', attachments = '[]'::jsonb, mentions = '{}'
   where id = p_id returning * into m;
  return m;
end $$;

-- 준공사진(서류작성 → 준공사진, DB 기록이 없는 서류) 만든 뒤 화면이 부른다. 같은 사람 10분 안 거듭은 한 줄
create or replace function public.chat_note_photo(p_project uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.get_my_user_id();
begin
  if v_me is null or not public.is_internal_staff() or not public.has_perm('docs_photo') then return false; end if;
  if not exists (select 1 from public.projects p where p.id = p_project) then return false; end if;
  if exists (select 1 from public.chat_messages c where c.project_id = p_project and c.kind = 'system' and c.sys_type = 'doc_photo'
               and c.sys_data->>'actor' = v_me::text and c.created_at > now() - interval '10 minutes') then return false; end if;
  perform public.chat_sys(p_project, 'doc_photo', '준공사진 만듦' || public.chat_by(public.chat_uname(v_me)));
  return true;
end $$;

-- Edge Function chat-push 가 부른다(service_role 만): 메시지 요약 + 대상 기기
create or replace function public.chat_push_targets(p_message_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (
    select c.*, p.name as pname, p.mgmt_no
      from public.chat_messages c join public.projects p on p.id = c.project_id
     where c.id = p_message_id and c.kind in ('text', 'file') and not c.deleted
  ), parts as (
    select pid.uid from m cross join lateral public.chat_participant_ids(m.project_id) as pid(uid)
     where not exists (select 1 from public.chat_mutes x where x.project_id = m.project_id and x.user_id = pid.uid)
  ), ments as (
    select mm.uid from m cross join lateral unnest(m.mentions) as mm(uid) where public.chat_user_ok(mm.uid)
  ), t as (
    select z.uid, bool_or(z.mention) as mention
      from (select uid, false as mention from parts union all select uid, true from ments) z
     where z.uid is distinct from (select m.author_id from m)
     group by z.uid
  )
  select jsonb_build_object(
    'message', (select jsonb_build_object('project_id', m.project_id, 'project', m.pname, 'mgmt_no', m.mgmt_no,
                  'author', m.author_name, 'kind', m.kind, 'body', left(m.body, 120),
                  'files', jsonb_array_length(m.attachments), 'file_name', m.attachments->0->>'name') from m),
    'preview', coalesce((select (s.chat->>'preview')::boolean from public.app_settings s where s.id = 1), true),
    'targets', coalesce((select jsonb_agg(jsonb_build_object('sub_id', s.id, 'user_id', s.user_id, 'endpoint', s.endpoint,
                                                           'p256dh', s.p256dh, 'auth', s.auth, 'mention', t.mention))
                           from t join public.push_subscriptions s on s.user_id = t.uid), '[]'::jsonb))
$$;

-- ── 6. 시스템 소식 트리거 ───────────────────────────────────────────
create or replace function public.chat_on_projects()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_by text := public.chat_by(public.chat_uname(public.get_my_user_id()));
begin
  if tg_op = 'INSERT' then
    perform public.chat_sys(new.id, 'project_created',
      '용역 등록 — 대화방이 열렸습니다' || coalesce(' · PM ' || public.chat_pm_text(new.pm_id, new.pm_external_name), '') || v_by);
    return null;
  end if;
  if new.status is distinct from old.status then
    perform public.chat_sys(new.id, 'status',
      '상태 변경: ' || coalesce(old.status, '—') || ' → ' || coalesce(new.status, '—')
      || case when new.status = '계약취소' and nullif(btrim(coalesce(new.status_note, '')), '') is not null then ' · 사유: ' || new.status_note else '' end
      || v_by, jsonb_build_object('old', old.status, 'new', new.status));
  end if;
  if new.pm_id is distinct from old.pm_id or new.pm_external_name is distinct from old.pm_external_name then
    perform public.chat_sys(new.id, 'pm',
      'PM 변경: ' || coalesce(public.chat_pm_text(old.pm_id, old.pm_external_name), '없음') || ' → '
      || coalesce(public.chat_pm_text(new.pm_id, new.pm_external_name), '없음') || v_by,
      jsonb_build_object('old', old.pm_id, 'new', new.pm_id));
  end if;
  if new.start_date is distinct from old.start_date or new.end_date is distinct from old.end_date then
    perform public.chat_sys(new.id, 'dates',
      '기간 변경: ' || public.chat_period(old.start_date, old.end_date) || ' → ' || public.chat_period(new.start_date, new.end_date) || v_by,
      jsonb_build_object('old_end', old.end_date, 'new_end', new.end_date));
  end if;
  if new.mgmt_no is distinct from old.mgmt_no and new.mgmt_no is not null then
    perform public.chat_sys(new.id, 'mgmt_no',
      '관리번호 ' || new.mgmt_no || case when old.mgmt_no is null then ' 부여' else ' (이전 ' || old.mgmt_no || ')' end || v_by);
  end if;
  return null;
end $$;
create trigger chat_projects_sys after insert or update of status, pm_id, pm_external_name, start_date, end_date, mgmt_no
  on public.projects for each row execute function public.chat_on_projects();

-- 참여인원: PM 행(자동 추가·해제)은 PM 변경 소식이 대신한다
create or replace function public.chat_on_members()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_by text := public.chat_by(public.chat_uname(public.get_my_user_id()));
begin
  if tg_op = 'INSERT' then
    if new.role = 'pm' then return null; end if;
    if new.role = 'chat' then
      perform public.chat_sys(new.project_id, 'member_chat',
        coalesce(public.chat_uname(new.user_id), '?') || ' 님이 대화에 참여했습니다(참여인원 추가)', jsonb_build_object('user', new.user_id));
    else
      perform public.chat_sys(new.project_id, 'member_add',
        '참여인원 추가: ' || coalesce(public.chat_uname(new.user_id), '?') || '(' || public.chat_role_text(new.role) || ')' || v_by,
        jsonb_build_object('user', new.user_id, 'role', new.role));
    end if;
  elsif tg_op = 'DELETE' then
    if old.role = 'pm' then return null; end if;
    perform public.chat_sys(old.project_id, 'member_remove',
      '참여인원 제외: ' || coalesce(public.chat_uname(old.user_id), '?') || '(' || public.chat_role_text(old.role) || ')' || v_by,
      jsonb_build_object('user', old.user_id, 'role', old.role));
  elsif new.role is distinct from old.role and old.role <> 'pm' and new.role <> 'pm' then   -- PM 이 되거나 빠지는 것은 PM 변경 소식이 대신
    perform public.chat_sys(new.project_id, 'member_role',
      '참여인원 역할: ' || coalesce(public.chat_uname(new.user_id), '?') || ' ' || public.chat_role_text(old.role) || ' → ' || public.chat_role_text(new.role) || v_by,
      jsonb_build_object('user', new.user_id, 'old', old.role, 'new', new.role));
  end if;
  return null;
end $$;
create trigger chat_members_sys after insert or delete or update of role on public.project_members
  for each row execute function public.chat_on_members();

-- 주요공정(공정 단계)
create or replace function public.chat_on_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_by text := public.chat_by(public.chat_uname(public.get_my_user_id())); r record; v_t text;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  v_t :='[' || coalesce(r.type, '공정') || '] ' || coalesce(r.title, '');
  if tg_op = 'INSERT' then
    perform public.chat_sys(r.project_id, 'event_add', '주요공정 등록: ' || v_t || ' · ' || coalesce(to_char(r.event_date, 'YYYY-MM-DD'), '날짜 없음') || v_by);
  elsif tg_op = 'DELETE' then
    perform public.chat_sys(r.project_id, 'event_del', '주요공정 삭제: ' || v_t || ' · ' || coalesce(to_char(r.event_date, 'YYYY-MM-DD'), '날짜 없음') || v_by);
  else
    if coalesce(new.done, false) is distinct from coalesce(old.done, false) then
      perform public.chat_sys(new.project_id, 'event_done', case when coalesce(new.done, false) then '주요공정 완료: ' else '주요공정 완료 취소: ' end || v_t || v_by);
    end if;
    if new.event_date is distinct from old.event_date then
      perform public.chat_sys(new.project_id, 'event_date', '주요공정 일정 변경: ' || v_t || ' · '
        || coalesce(to_char(old.event_date, 'YYYY-MM-DD'), '—') || ' → ' || coalesce(to_char(new.event_date, 'YYYY-MM-DD'), '—') || v_by);
    elsif new.title is distinct from old.title or new.type is distinct from old.type then
      perform public.chat_sys(new.project_id, 'event_edit', '주요공정 수정: ' || v_t || v_by);
    end if;
  end if;
  return null;
end $$;
create trigger chat_events_sys after insert or delete or update of done, event_date, title, type on public.project_events
  for each row execute function public.chat_on_events();

-- 주간보고 공정률
create or replace function public.chat_on_weekly()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_by text := public.chat_by(public.chat_uname(public.get_my_user_id())); v_w text;
begin
  v_w := '주간보고(' || to_char(new.week_date, 'MM/DD') || ' 주)';
  if tg_op = 'INSERT' then
    perform public.chat_sys(new.project_id, 'weekly', v_w || ' 공정률 ' || coalesce(new.progress_pct, 0) || '%'
      || case when new.prev_pct is not null and new.prev_pct is distinct from new.progress_pct then ' (지난주 ' || new.prev_pct || '%)' else '' end || v_by,
      jsonb_build_object('week', new.week_date, 'pct', new.progress_pct));
  elsif new.progress_pct is distinct from old.progress_pct then
    perform public.chat_sys(new.project_id, 'weekly', v_w || ' 공정률 수정: ' || coalesce(old.progress_pct, 0) || '% → ' || coalesce(new.progress_pct, 0) || '%' || v_by,
      jsonb_build_object('week', new.week_date, 'pct', new.progress_pct));
  end if;
  return null;
end $$;
create trigger chat_weekly_sys after insert or update of progress_pct on public.weekly_reports
  for each row execute function public.chat_on_weekly();

-- 계약·변경계약(공정관리 화면의 change_logs 종류만 본다 — 값에는 금액이 있어 읽지 않음)
create or replace function public.chat_on_changelog()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_label text;
begin
  if new.project_id is null then return null; end if;
  v_label := case new.field_name
    when '계약서 등록' then '계약서 등록'
    when '나라장터 등록' then '나라장터 계약 등록'
    when '계약변경' then '변경계약 반영'
    when '계약변경(나라장터)' then '변경계약 반영(나라장터)'
    when '계약서 반영' then '변경계약 반영'
    else null end;
  if v_label is null then return null; end if;
  perform public.chat_sys(new.project_id, 'contract', v_label || public.chat_by(public.chat_uname(new.changed_by)),
    jsonb_build_object('field', new.field_name));
  return null;
end $$;
create trigger chat_changelog_sys after insert on public.change_logs
  for each row execute function public.chat_on_changelog();

-- 서류작성(착수계·준공계) 발급 — 다시 내려받기(같은 번호)는 쓰지 않음
create or replace function public.chat_on_docs()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_label text;
begin
  if new.project_id is null or coalesce(new.detail, '{}'::jsonb) ? 'reissue_of' then return null; end if;
  v_label := case new.doc_type when 'chaksu' then '착수계' when 'jungonggye' then '준공계' else new.doc_type end;
  perform public.chat_sys(new.project_id, 'doc',
    v_label || case when coalesce(new.detail, '{}'::jsonb) ? 'remade_of' then ' 다시 만듦' else ' 발급' end
    || case when coalesce(array_length(new.doc_numbers, 1), 0) > 0 then ' · ' || array_to_string(new.doc_numbers, ', ') else '' end
    || public.chat_by(coalesce(new.created_by_name, public.chat_uname(new.created_by))),
    jsonb_build_object('doc_type', new.doc_type, 'log_id', new.id));
  return null;
end $$;
create trigger chat_docs_sys after insert on public.doc_issue_logs
  for each row execute function public.chat_on_docs();

-- 기한 임박(하루 한 번 예약): 진행중 용역의 준공일까지 남은 날이 due_days 에 들면. 같은 날짜·같은 D 는 한 번만
create or replace function public.chat_due_tick()
returns integer language plpgsql security definer set search_path = public as $$
declare
  d date := (now() at time zone 'Asia/Seoul')::date;
  v_days int[]; v_raw jsonb; n int := 0; r record; k int;
  wd text[] := array['일', '월', '화', '수', '목', '금', '토'];
begin
  select s.chat->'due_days' into v_raw from public.app_settings s where s.id = 1;
  if v_raw is null or jsonb_typeof(v_raw) <> 'array' then v_days := array[7, 1];
  else select coalesce(array_agg(t.v::int), '{}') into v_days from jsonb_array_elements_text(v_raw) as t(v) where t.v ~ '^[0-9]{1,3}$';
  end if;
  if coalesce(array_length(v_days, 1), 0) = 0 then return 0; end if;
  for r in select p.id, p.end_date from public.projects p
            where p.status = '진행중' and p.end_date is not null and (p.end_date - d) = any (v_days) loop
    k := r.end_date - d;
    if not exists (select 1 from public.chat_messages c
                    where c.project_id = r.id and c.kind = 'system' and c.sys_type = 'due'
                      and c.sys_data->>'end_date' = r.end_date::text and c.sys_data->>'days' = k::text) then
      perform public.chat_sys(r.id, 'due',
        '준공 기한 D-' || k || ' · ' || to_char(r.end_date, 'YYYY-MM-DD') || '(' || wd[extract(dow from r.end_date)::int + 1] || ')',
        jsonb_build_object('end_date', r.end_date, 'days', k));
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- ── 7. 실행 권한 ────────────────────────────────────────────────────
-- 화면이 부르는 함수 + 화면 권한으로 도는 저장 트리거(INVOKER)가 부르는 함수
revoke all on function public.chat_room_list(), public.chat_unread_counts(), public.chat_mark_read(uuid, timestamptz),
  public.chat_set_mute(uuid, boolean), public.chat_notice_ack(), public.chat_edit(uuid, text), public.chat_delete(uuid),
  public.chat_note_photo(uuid), public.chat_join(uuid, uuid), public.chat_attach_clean(jsonb),
  public.chat_my_name(), public.chat_mentions_clean(uuid[]) from public, anon;
grant execute on function public.chat_room_list(), public.chat_unread_counts(), public.chat_mark_read(uuid, timestamptz),
  public.chat_set_mute(uuid, boolean), public.chat_notice_ack(), public.chat_edit(uuid, text), public.chat_delete(uuid),
  public.chat_note_photo(uuid), public.chat_join(uuid, uuid), public.chat_attach_clean(jsonb),
  public.chat_my_name(), public.chat_mentions_clean(uuid[]) to authenticated;
-- 안에서만 쓰는 함수(소유자 권한 트리거·예약·Edge Function). 남의 이름·상태를 묻는 함수(chat_uname · chat_user_ok)도 여기
revoke all on function public.chat_sys(uuid, text, text, jsonb), public.chat_participant_ids(uuid), public.chat_push_targets(uuid),
  public.chat_uname(uuid), public.chat_user_ok(uuid),
  public.chat_due_tick(), public.chat_by(text), public.chat_pm_text(uuid, text), public.chat_role_text(text), public.chat_period(date, date),
  public.chat_messages_before_ins(), public.chat_push_notify(), public.chat_on_projects(), public.chat_on_members(),
  public.chat_on_events(), public.chat_on_weekly(), public.chat_on_changelog(), public.chat_on_docs()
  from public, anon, authenticated;
grant execute on function public.chat_push_targets(uuid) to service_role;

-- ── 8. Realtime · 예약 ──────────────────────────────────────────────
alter publication supabase_realtime add table public.chat_messages;
select cron.schedule('chat-due', '7 23 * * *', 'select public.chat_due_tick()');
