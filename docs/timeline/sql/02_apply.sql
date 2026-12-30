-- =====================================================================
-- 진행현황(용역별) · 직원 타임라인
-- 영향 범위: 새 표 2 · 새 함수 7 · chat_messages 에 AFTER UPDATE 트리거 1(대화 저장·알림은 그대로).
--            기존 표의 행·정책·함수는 바꾸지 않는다. 되돌리기 = 03_rollback.sql
-- 앞서 있어야 하는 것: docs/chat/sql/02_apply.sql
-- =====================================================================
begin;

-- 정리된 기록. 날짜 = 일한 날. kind = config TIMELINE.KINDS 의 key(이름은 화면이 붙인다)
create table public.project_timeline (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  work_date     date not null,
  work_end      date,
  kind          text not null check (kind ~ '^[a-z][a-z0-9_]{0,19}$'),
  content       text not null check (char_length(btrim(content)) between 1 and 500),
  people        uuid[] not null default '{}',           -- 담당 + 동행 직원
  people_text   text check (char_length(people_text) <= 100),  -- 계정 없는 사람
  source_ids    uuid[] not null default '{}',           -- 바탕이 된 대화 글
  needs_check   boolean not null default false,         -- 정리한 뒤 원래 글이 바뀜
  hidden        boolean not null default false,
  hidden_reason text check (hidden_reason in ('manual', 'source')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.users(id),
  constraint project_timeline_period_chk check (work_end is null or work_end > work_date)
);
create index project_timeline_proj on public.project_timeline (project_id, work_date desc);
create index project_timeline_people on public.project_timeline using gin (people);
create index project_timeline_sources on public.project_timeline using gin (source_ids);
comment on table public.project_timeline is '용역 진행현황 — 프로젝트 대화 글을 정리한 기록. 원문은 chat_messages 그대로.';

-- 정리할 때 뺀 사소한 글(미정리로 다시 보이지 않게)
create table public.project_timeline_skips (
  message_id uuid primary key references public.chat_messages(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.project_timeline enable row level security;
alter table public.project_timeline_skips enable row level security;
create policy project_timeline_select on public.project_timeline for select to authenticated
  using ((select public.is_internal_staff()));
create policy project_timeline_skips_select on public.project_timeline_skips for select to authenticated
  using ((select public.is_internal_staff()));
revoke all on public.project_timeline, public.project_timeline_skips from anon, authenticated;
grant select on public.project_timeline, public.project_timeline_skips to authenticated;

-- 고칠 수 있는 사람 = 그 용역 PM 또는 project_manage(기본 관리자 + 관리팀)
create function public.timeline_can_edit(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.is_internal_staff() and (public.has_perm('project_manage')
    or exists (select 1 from public.projects p where p.id = p_project and p.pm_id = public.get_my_user_id())), false)
$$;

create function public.timeline_names(p_people uuid[], p_text text)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(n order by o), '{}') from (
    select u.name as n, x.o from unnest(p_people) with ordinality x(id, o) join public.users u on u.id = x.id
    union all
    select btrim(p_text), 1000 where btrim(coalesce(p_text, '')) <> '') t
$$;

-- 용역 하나: 정리된 줄 + 아직 정리 전인 글
create function public.timeline_project(p_project uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.is_internal_staff(), false) then raise exception '권한이 없습니다.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'can_edit', public.timeline_can_edit(p_project),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'date', t.work_date, 'end', t.work_end, 'kind', t.kind, 'content', t.content,
        'people', to_jsonb(t.people), 'people_text', t.people_text,
        'names', to_jsonb(public.timeline_names(t.people, t.people_text)), 'check', t.needs_check)
        order by t.work_date desc, t.created_at desc, t.id)
      from public.project_timeline t where t.project_id = p_project and not t.hidden), '[]'::jsonb),
    'raw', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'date', (m.created_at at time zone 'Asia/Seoul')::date, 'content', m.body,
        'files', (select jsonb_agg(a ->> 'name') from jsonb_array_elements(m.attachments) a where a ->> 'name' is not null),
        'names', jsonb_build_array(m.author_name)) order by m.created_at desc, m.id)
      from public.chat_messages m
      where m.project_id = p_project and m.kind in ('text', 'file') and not m.deleted
        and not exists (select 1 from public.project_timeline t where t.source_ids @> array[m.id])
        and not exists (select 1 from public.project_timeline_skips s where s.message_id = m.id)), '[]'::jsonb));
end $$;

-- 직원 한 사람의 한 해: 정리된 줄(동행 포함) + 그 사람이 쓴 정리 전 글
create function public.timeline_person(p_user uuid, p_year int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_s date := make_date(p_year, 1, 1); v_e date := make_date(p_year, 12, 31);
begin
  if not coalesce(public.is_internal_staff(), false) then raise exception '권한이 없습니다.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'first_year', (select extract(year from least(
        (select min(t.work_date) from public.project_timeline t where t.people @> array[p_user] and not t.hidden),
        (select min((m.created_at at time zone 'Asia/Seoul')::date) from public.chat_messages m where m.author_id = p_user and not m.deleted)))::int),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'date', t.work_date, 'end', t.work_end, 'kind', t.kind, 'content', t.content,
        'names', to_jsonb(public.timeline_names(t.people, t.people_text)), 'check', t.needs_check,
        'project_id', p.id, 'no', p.mgmt_no, 'project', p.name) order by t.work_date desc, t.created_at desc, t.id)
      from public.project_timeline t join public.projects p on p.id = t.project_id
      where t.people @> array[p_user] and not t.hidden
        and t.work_date <= v_e and coalesce(t.work_end, t.work_date) >= v_s), '[]'::jsonb),
    'raw', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'date', (m.created_at at time zone 'Asia/Seoul')::date, 'content', m.body,
        'files', (select jsonb_agg(a ->> 'name') from jsonb_array_elements(m.attachments) a where a ->> 'name' is not null),
        'project_id', p.id, 'no', p.mgmt_no, 'project', p.name) order by m.created_at desc, m.id)
      from public.chat_messages m join public.projects p on p.id = m.project_id
      where m.author_id = p_user and m.kind in ('text', 'file') and not m.deleted
        and m.created_at >= (v_s::timestamp at time zone 'Asia/Seoul')
        and m.created_at < ((v_e + 1)::timestamp at time zone 'Asia/Seoul')
        and not exists (select 1 from public.project_timeline t where t.source_ids @> array[m.id])
        and not exists (select 1 from public.project_timeline_skips s where s.message_id = m.id)), '[]'::jsonb));
end $$;

-- 고를 수 있는 직원(이름만). 관리자 전용 계정은 본인일 때만
create function public.timeline_staff()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.is_internal_staff(), false) then raise exception '권한이 없습니다.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) order by u.name, u.id)
    from public.users u where public.chat_user_ok(u.id) and (u.role <> 'admin' or u.id = public.get_my_user_id())), '[]'::jsonb);
end $$;

-- 정리된 줄 고치기 · 빼기 (PM · 관리팀)
create function public.timeline_update(p_id uuid, p_date date, p_end date, p_kind text, p_content text,
  p_people uuid[], p_people_text text, p_hide boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_project uuid;
begin
  select project_id into v_project from public.project_timeline where id = p_id and not hidden for update;
  if v_project is null then raise exception '기록을 찾을 수 없습니다.' using errcode = 'P0002'; end if;
  if not public.timeline_can_edit(v_project) then raise exception '이 용역의 PM과 관리팀만 고칠 수 있습니다.' using errcode = '42501'; end if;
  if p_hide then
    update public.project_timeline set hidden = true, hidden_reason = 'manual', updated_at = now(), updated_by = public.get_my_user_id() where id = p_id;
    return;
  end if;
  if exists (select 1 from unnest(coalesce(p_people, '{}')) x where not exists (select 1 from public.users u where u.id = x)) then
    raise exception '없는 직원이 들어 있습니다.' using errcode = '22023';
  end if;
  update public.project_timeline
     set work_date = p_date, work_end = nullif(p_end, p_date), kind = p_kind, content = btrim(p_content),
         people = coalesce(p_people, '{}'), people_text = nullif(btrim(p_people_text), ''),
         needs_check = false, updated_at = now(), updated_by = public.get_my_user_id()
   where id = p_id;
end $$;

-- 원래 글이 바뀌면 「다시 확인」, 바탕 글이 모두 지워지면 줄도 뺀다. 실패해도 대화 저장은 그대로
create function public.timeline_on_chat()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.deleted and not old.deleted then
    update public.project_timeline t
       set hidden = true, hidden_reason = 'source', updated_at = now()
     where t.source_ids @> array[new.id] and not t.hidden
       and not exists (select 1 from public.chat_messages m where m.id = any(t.source_ids) and m.id <> new.id and not m.deleted);
    update public.project_timeline set needs_check = true where source_ids @> array[new.id] and not hidden;
  elsif new.body is distinct from old.body then
    update public.project_timeline set needs_check = true where source_ids @> array[new.id] and not hidden;
    -- 사소해서 뺀 글을 고쳤으면 다시 미정리로
    delete from public.project_timeline_skips where message_id = new.id;
  end if;
  return null;
exception when others then
  raise warning 'timeline_on_chat: %', sqlstate;
  return null;
end $$;
create trigger chat_messages_timeline_trg after update of body, deleted on public.chat_messages
  for each row execute function public.timeline_on_chat();

revoke all on function public.timeline_can_edit(uuid), public.timeline_names(uuid[], text), public.timeline_project(uuid),
  public.timeline_person(uuid, int), public.timeline_staff(),
  public.timeline_update(uuid, date, date, text, text, uuid[], text, boolean), public.timeline_on_chat() from public, anon, authenticated;
grant execute on function public.timeline_project(uuid), public.timeline_person(uuid, int), public.timeline_staff(),
  public.timeline_update(uuid, date, date, text, text, uuid[], text, boolean) to authenticated;
commit;
