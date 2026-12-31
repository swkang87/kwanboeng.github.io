-- 날짜별 타임라인 — 한 달치 기록을 한 번에(화면이 날짜별 건수와 그날 목록을 같은 자료로 만든다). 표는 바꾸지 않고 읽기만 한다.
-- 스냅샷 = 새 함수 하나뿐이라 필요 없음(적용 전 timeline_month 없음). 되돌리기 = 09_day_rollback.sql
begin;
-- p_month = 그 달의 아무 날. 그 달과 하루라도 겹치는 기록을 모두 준다.
--   rows 정리된 줄 · raw 정리 전 대화 글(쓴 날) · sys 저절로 남는 소식(상태·계약·서류·주요공정 완료만, 나머지는 자주 생겨 뺌)
--   away 출장·외근·승인된 휴가(사유 없음, 퇴사한 직원의 지난 기록 포함)
create function public.timeline_month(p_month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_s date := date_trunc('month', p_month)::date; v_e date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_ts timestamptz := v_s::timestamp at time zone 'Asia/Seoul'; v_te timestamptz := (v_e + 1)::timestamp at time zone 'Asia/Seoul';
begin
  if not coalesce(public.is_internal_staff(), false) then raise exception '권한이 없습니다.' using errcode = '42501'; end if;
  if p_month is null then raise exception '날짜가 없습니다.' using errcode = '22023'; end if;
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'date', t.work_date, 'end', t.work_end, 'kind', t.kind, 'content', t.content,
        'names', to_jsonb(public.timeline_names(t.people, t.people_text)), 'check', t.needs_check,
        'project_id', p.id, 'no', p.mgmt_no, 'project', p.name) order by t.work_date, t.created_at, t.id)
      from public.project_timeline t join public.projects p on p.id = t.project_id
      where not t.hidden and t.work_date <= v_e and coalesce(t.work_end, t.work_date) >= v_s), '[]'::jsonb),
    'raw', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'date', (m.created_at at time zone 'Asia/Seoul')::date, 'content', m.body,
        'files', (select jsonb_agg(a ->> 'name') from jsonb_array_elements(m.attachments) a where a ->> 'name' is not null),
        'names', jsonb_build_array(coalesce(m.author_name, '')),
        'project_id', p.id, 'no', p.mgmt_no, 'project', p.name) order by m.created_at, m.id)
      from public.chat_messages m join public.projects p on p.id = m.project_id
      where m.kind in ('text', 'file') and not m.deleted and m.created_at >= v_ts and m.created_at < v_te
        and not exists (select 1 from public.project_timeline t where t.source_ids @> array[m.id])
        and not exists (select 1 from public.project_timeline_skips s where s.message_id = m.id)), '[]'::jsonb),
    'sys', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'date', (m.created_at at time zone 'Asia/Seoul')::date, 'content', m.body,
        'project_id', p.id, 'no', p.mgmt_no, 'project', p.name) order by m.created_at, m.id)
      from public.chat_messages m join public.projects p on p.id = m.project_id
      where m.kind = 'system' and m.sys_type in ('status', 'contract', 'doc', 'doc_photo', 'event_done')
        and not m.deleted and m.created_at >= v_ts and m.created_at < v_te
        and not exists (select 1 from public.project_timeline t where t.source_ids @> array[m.id])
        and not exists (select 1 from public.project_timeline_skips s where s.message_id = m.id)), '[]'::jsonb),
    'away', coalesce((select jsonb_agg(x.j || jsonb_build_object('names', jsonb_build_array(u.name)) order by u.name, x.j ->> 'date')
      from public.users u cross join lateral jsonb_array_elements(public.timeline_away(u.id, v_s, v_e)) x(j)
      where u.role is distinct from 'contractor'), '[]'::jsonb));
end $$;
revoke all on function public.timeline_month(date) from public, anon;
grant execute on function public.timeline_month(date) to authenticated;
commit;
