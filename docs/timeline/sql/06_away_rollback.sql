-- 05 되돌리기(함수만, 데이터 영향 없음). 화면은 away 가 없어도 그대로 동작한다.
begin;
create or replace function public.timeline_person(p_user uuid, p_year int)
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
drop function if exists public.timeline_away(uuid, date, date);
commit;
