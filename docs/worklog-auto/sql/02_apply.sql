-- 업무일지 자동 기록 — 여러 화면에 이미 남는 기록을 사람·날짜별로 모아 읽는 함수 하나.
-- 영향: 새 함수 worklog_days 뿐. 표·정책·기존 함수는 바꾸지 않고, 쓰기도 없다. 되돌리기 = 03_rollback.sql
begin;
-- p_user = 한 사람 / p_teams = 여러 팀(팀 이름). p_event_types = 담당(PM)의 일로 볼 주요공정 종류(화면 설정값).
-- 돌려주는 값 = { people:[{id,name,team}], items:[{u,date,end,src,...}] }
--   src: tl 정리한 기록 · chat 정리 전 대화 글 · away 출장·외근·휴가 · weekly 주간보고 · letter 공문 · doc 서류 발급 · event 보고회 등 · todo 할 일
--        ot 초과근무(본인 또는 worklog_all) · hand 직접 쓴 일지(본인 또는 worklog_all) · hand_admin 관리팀이 직접 쓴 일지(본인 또는 worklog_admin)
-- 관리팀(app_settings.admin_team_name) 사람의 일지는 본인 또는 worklog_admin 만 본다.
create function public.worklog_days(p_from date, p_to date, p_user uuid default null, p_teams text[] default null, p_event_types text[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := public.get_my_user_id();
  v_all boolean; v_adm boolean; v_admin_team text; v_ids uuid[]; v_people jsonb; v_items jsonb;
  v_ts timestamptz := p_from::timestamp at time zone 'Asia/Seoul'; v_te timestamptz := (p_to + 1)::timestamp at time zone 'Asia/Seoul';
begin
  if v_me is null or not coalesce(public.is_internal_staff(), false) then raise exception '권한이 없습니다.' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then raise exception '기간이 올바르지 않습니다.' using errcode = '22023'; end if;
  if p_user is null and p_teams is null then raise exception '사람이나 팀이 필요합니다.' using errcode = '22023'; end if;
  v_all := coalesce(public.has_perm('worklog_all'), false);
  v_adm := coalesce(public.has_perm('worklog_admin'), false);
  select admin_team_name into v_admin_team from public.app_settings where id = 1;

  select array_agg(u.id), jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'team', t.name) order by u.name)
    into v_ids, v_people
  from public.users u left join public.teams t on t.id = u.team_id
  where u.role is distinct from 'contractor'
    and (p_user is null or u.id = p_user) and (p_teams is null or t.name = any(p_teams))
    and (p_user is not null or u.leave_date is null or u.leave_date >= p_from)
    and (u.id = v_me or v_adm or t.name is distinct from v_admin_team);
  if v_ids is null then return jsonb_build_object('people', '[]'::jsonb, 'items', '[]'::jsonb); end if;

  select jsonb_agg(x.j order by x.d, x.o, x.j ->> 'id') into v_items from (
    -- 정리한 기록
    select t.work_date d, t.created_at o, jsonb_build_object('u', w.id, 'id', t.id, 'src', 'tl', 'date', t.work_date, 'end', t.work_end, 'kind', t.kind,
        'content', t.content, 'names', to_jsonb(public.timeline_names(t.people, t.people_text)), 'check', t.needs_check,
        'project_id', p.id, 'no', p.mgmt_no, 'project', p.name) j
      from public.project_timeline t join public.projects p on p.id = t.project_id join unnest(v_ids) w(id) on w.id = any(t.people)
      where not t.hidden and t.work_date <= p_to and coalesce(t.work_end, t.work_date) >= p_from
    union all -- 정리 전 대화 글(쓴 날)
    select (m.created_at at time zone 'Asia/Seoul')::date, m.created_at, jsonb_build_object('u', m.author_id, 'id', m.id, 'src', 'chat',
        'date', (m.created_at at time zone 'Asia/Seoul')::date, 'content', m.body,
        'files', (select jsonb_agg(a ->> 'name') from jsonb_array_elements(m.attachments) a where a ->> 'name' is not null),
        'project_id', p.id, 'no', p.mgmt_no, 'project', p.name)
      from public.chat_messages m join public.projects p on p.id = m.project_id
      where m.author_id = any(v_ids) and m.kind in ('text', 'file') and not m.deleted and m.created_at >= v_ts and m.created_at < v_te
        and not exists (select 1 from public.project_timeline t where t.source_ids @> array[m.id])
        and not exists (select 1 from public.project_timeline_skips s where s.message_id = m.id)
    union all -- 출장·외근·승인된 휴가(사유 없음)
    select (a.j ->> 'date')::date, null, a.j || jsonb_build_object('u', w.id, 'src', 'away')
      from unnest(v_ids) w(id) cross join lateral jsonb_array_elements(public.timeline_away(w.id, p_from, p_to)) a(j)
    union all -- 주간보고(올린 날 — created_at 은 UTC 로 저장된 시각)
    select (r.created_at at time zone 'UTC' at time zone 'Asia/Seoul')::date, r.created_at at time zone 'UTC', jsonb_build_object('u', r.reported_by, 'id', r.id, 'src', 'weekly',
        'date', (r.created_at at time zone 'UTC' at time zone 'Asia/Seoul')::date, 'pct', r.progress_pct, 'prev', r.prev_pct,
        'project_id', p.id, 'no', p.mgmt_no, 'project', p.name)
      from public.weekly_reports r join public.projects p on p.id = r.project_id
      where r.reported_by = any(v_ids) and r.created_at at time zone 'UTC' >= v_ts and r.created_at at time zone 'UTC' < v_te
    union all -- 공문(서류에 딸린 공문은 아래 서류 줄로, 예전 대장에서 옮긴 것은 뺌)
    select l.issued_date, l.created_at, jsonb_build_object('u', l.author_id, 'id', l.id, 'src', 'letter', 'date', l.issued_date, 'doc_no', l.doc_no,
        'content', l.title, 'draft', l.status = 'draft', 'project_id', p.id, 'no', p.mgmt_no, 'project', p.name)
      from public.official_letters l left join public.projects p on p.id = l.project_id
      where l.author_id = any(v_ids) and not coalesce(l.imported, false) and l.kind <> 'doc' and l.status not in ('canceled', 'rejected')
        and l.issued_date between p_from and p_to
    union all -- 착수계·준공계 등 서류 발급(같은 서류 다시 내려받기는 뺌)
    select (g.created_at at time zone 'Asia/Seoul')::date, g.created_at, jsonb_build_object('u', g.created_by, 'id', g.id, 'src', 'doc',
        'date', (g.created_at at time zone 'Asia/Seoul')::date, 'doc_type', g.doc_type, 'content', g.title, 'remade', coalesce(g.detail ->> 'remade_of', '') <> '',
        'project_id', p.id, 'no', p.mgmt_no, 'project', p.name)
      from public.doc_issue_logs g left join public.projects p on p.id = g.project_id
      where g.created_by = any(v_ids) and coalesce(g.detail ->> 'reissue_of', '') = '' and g.created_at >= v_ts and g.created_at < v_te
    union all -- 내가 PM 인 보고회·위원회 등(지난 날과 오늘 것만)
    select e.event_date, null, jsonb_build_object('u', p.pm_id, 'id', e.id, 'src', 'event', 'date', e.event_date, 'kind', e.type, 'content', e.title,
        'project_id', p.id, 'no', p.mgmt_no, 'project', p.name)
      from public.project_events e join public.projects p on p.id = e.project_id
      where p.pm_id = any(v_ids) and e.type = any(coalesce(p_event_types, '{}'))
        and e.event_date between p_from and least(p_to, (now() at time zone 'Asia/Seoul')::date)
    union all -- 관리팀 할 일(완료를 누른 사람)
    select (s.completed_at at time zone 'Asia/Seoul')::date, s.completed_at, jsonb_build_object('u', s.completed_by, 'id', s.id, 'src', 'todo',
        'date', (s.completed_at at time zone 'Asia/Seoul')::date, 'content', s.title)
      from public.shared_todos s
      where s.scope = 'admin' and s.status = '완료' and s.completed_by = any(v_ids) and (v_adm or s.completed_by = v_me)
        and s.completed_at >= v_ts and s.completed_at < v_te
    union all -- 초과근무
    select o.log_date, null, jsonb_build_object('u', o.user_id, 'id', 'ot' || o.id, 'src', 'ot', 'date', o.log_date, 'start', o.overtime_start, 'stop', o.overtime_end,
        'content', o.overtime_reason)
      from public.work_logs o
      where o.overtime and o.user_id = any(v_ids) and (v_all or o.user_id = v_me) and o.log_date between p_from and p_to
    union all -- 직접 쓴 일지(설계·지반 등)
    select h.log_date, null, jsonb_build_object('u', h.user_id, 'id', h.id, 'src', 'hand', 'date', h.log_date, 'tasks', h.tasks, 'issues', h.issues)
      from public.work_logs h
      where h.user_id = any(v_ids) and (v_all or h.user_id = v_me) and h.log_date between p_from and p_to
        and (h.tasks <> '[]'::jsonb or btrim(coalesce(h.issues, '')) <> '')
    union all -- 직접 쓴 일지(관리팀)
    select h.log_date, null, jsonb_build_object('u', h.user_id, 'id', h.id, 'src', 'hand_admin', 'date', h.log_date, 'tasks', h.tasks, 'issues', h.issues)
      from public.admin_work_logs h
      where h.user_id = any(v_ids) and (v_adm or h.user_id = v_me) and h.log_date between p_from and p_to
        and (coalesce(h.tasks, '[]'::jsonb) <> '[]'::jsonb or btrim(coalesce(h.issues, '')) <> '')
  ) x(d, o, j);
  return jsonb_build_object('people', v_people, 'items', coalesce(v_items, '[]'::jsonb));
end $$;
revoke all on function public.worklog_days(date, date, uuid, text[], text[]) from public, anon;
grant execute on function public.worklog_days(date, date, uuid, text[], text[]) to authenticated;
commit;
