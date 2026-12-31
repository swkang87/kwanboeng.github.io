-- 직원 타임라인에 출장·외근(「오늘 사무실」 상태 기록)과 승인된 휴가를 더한다. 표는 바꾸지 않고 읽기만 한다.
-- 되돌리기 = 06_away_rollback.sql
begin;
-- 출장·외근: staff_status_log 를 이어 붙여 날짜 범위로. 같은 상태·행선지가 이어지면 한 줄,
--   10분 안에 다른 상태로 바꾼 것(잘못 누름·행선지 고침)은 뺀다. 아직 안 온 날은 적지 않는다(오늘까지).
--   기록은 근무시간 중 변경만 남으므로, 근무시간 밖에 사무실로 돌린 것은 지금 상태(staff_status)로 끝을 정한다.
-- 휴가: 승인(approved)만, 시작한 날부터. 사유는 내보내지 않는다.
create function public.timeline_away(p_user uuid, p_s date, p_e date)
returns jsonb language sql stable security definer set search_path = public as $$
  with g as (
    select l.*, coalesce((lag(l.status) over w, lag(l.destination) over w) is distinct from (l.status, l.destination), true) as fresh
      from public.staff_status_log l where l.user_id = p_user window w as (order by l.changed_at, l.id)
  ), n as (
    select g.*, sum(fresh::int) over (order by changed_at, id) as grp from g
  ), b as (
    select grp, status, destination, min(changed_at) as s_at, (array_agg(return_at order by changed_at desc, id desc))[1] as ret,
           max(changed_at) as last_at
      from n group by grp, status, destination
  ), c as (
    select b.*, lead(s_at) over (order by grp) as next_at from b
  ), e as (
    select c.*, least(coalesce(next_at, 'infinity'), coalesce(ret, 'infinity'), now(),
        case when next_at is null then coalesce((select x.updated_at from public.staff_status x where x.user_id = p_user and x.updated_at > c.last_at
               and (x.status, x.destination) is distinct from (c.status, c.destination)), 'infinity') else 'infinity' end,
        -- 복귀 시각 없는 외근은 그날만
        case when status = 'out' and ret is null then ((last_at at time zone 'Asia/Seoul')::date + 1)::timestamp at time zone 'Asia/Seoul' - interval '1 second' else 'infinity' end) as e_at
      from c where status in ('out', 'trip')
  ), t as (
    select status as kind, destination as content, (s_at at time zone 'Asia/Seoul')::date as d1,
           greatest((e_at at time zone 'Asia/Seoul')::date, (s_at at time zone 'Asia/Seoul')::date) as d2, min(s_at) as o
      from e where not (e_at < s_at + interval '10 minutes' and e_at < now() and e_at is distinct from ret)
     group by 1, 2, 3, 4      -- 같은 날 같은 곳에 다시 나간 것은 한 줄
  ), r as (
    select d1, o, jsonb_build_object('id', 's' || extract(epoch from o)::bigint || kind, 'kind', kind, 'date', d1, 'end', nullif(d2, d1), 'content', content) as j
      from t where d1 <= p_e and d2 >= p_s
    union all
    select l.start_date, l.start_date::timestamp at time zone 'Asia/Seoul',
           jsonb_build_object('id', l.id, 'kind', 'leave', 'date', l.start_date, 'end', nullif(coalesce(l.end_date, l.start_date), l.start_date),
             'type', l.type, 'days', l.days,
             'from', case when l.days < 1 then to_char(l.start_time, 'HH24:MI') end, 'to', case when l.days < 1 then to_char(l.end_time, 'HH24:MI') end)
      from public.leave_requests l
     where l.user_id = p_user and l.status = 'approved' and l.start_date <= (now() at time zone 'Asia/Seoul')::date
       and l.start_date <= p_e and coalesce(l.end_date, l.start_date) >= p_s
  )
  select coalesce(jsonb_agg(j order by d1 desc, o desc), '[]'::jsonb) from r
$$;
revoke all on function public.timeline_away(uuid, date, date) from public, anon, authenticated;

create or replace function public.timeline_person(p_user uuid, p_year int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_s date := make_date(p_year, 1, 1); v_e date := make_date(p_year, 12, 31);
begin
  if not coalesce(public.is_internal_staff(), false) then raise exception '권한이 없습니다.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'first_year', (select extract(year from least(
        (select min(t.work_date) from public.project_timeline t where t.people @> array[p_user] and not t.hidden),
        (select min(l.start_date) from public.leave_requests l where l.user_id = p_user and l.status = 'approved' and l.start_date <= (now() at time zone 'Asia/Seoul')::date),
        (select min((g.changed_at at time zone 'Asia/Seoul')::date) from public.staff_status_log g where g.user_id = p_user and g.status in ('out', 'trip')),
        (select min((m.created_at at time zone 'Asia/Seoul')::date) from public.chat_messages m where m.author_id = p_user and not m.deleted)))::int),
    'away', public.timeline_away(p_user, v_s, v_e),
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
commit;
