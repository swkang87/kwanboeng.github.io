-- 14_work_hours.sql 되돌리기: 함수·회사 기본을 예전 값으로. 직원별로 넣은 시간은 지우지 않고 칸을 남긴다(예전 함수는 읽지 않음).
-- 화면(직원관리 「근무시간」 칸)을 먼저 되돌린 뒤 실행한다.
begin;
create or replace function public.staff_status_after()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' and (old.status, old.destination, old.return_at) is not distinct from (new.status, new.destination, new.return_at) then
    return null;
  end if;
  if not public.in_work_hours(now()) then return null; end if;   -- 근무시간 밖에는 상태만 바뀌고 기록은 남기지 않는다
  insert into public.staff_status_log (user_id, status, destination, return_at, prev_status, prev_destination, prev_return_at, changed_by)
  values (new.user_id, new.status, new.destination, new.return_at,
          case when tg_op = 'UPDATE' then old.status end, case when tg_op = 'UPDATE' then old.destination end,
          case when tg_op = 'UPDATE' then old.return_at end, new.updated_by);
  return null;
end $$;

create or replace function public.home_today_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  d  date := (p_now at time zone 'Asia/Seoul')::date;
  nt time := (p_now at time zone 'Asia/Seoul')::time;
  midnight timestamptz := ((p_now at time zone 'Asia/Seoul')::date + 1)::timestamp at time zone 'Asia/Seoul';
  v_staff jsonb; v_next timestamptz;
begin
  if not public.is_internal_staff() then raise exception '직원만 볼 수 있습니다.' using errcode = '42501'; end if;

  with rows as (
  select t.name as tn, u.name as nm,
    jsonb_build_object(
      'id', u.id, 'name', u.name, 'team', t.name, 'position', u.position,
      -- 휴가 시간 중 > 회의·외근·출장 > 사무실
      'status', case when f.ft is not null or h.act then 'leave' when away then s.status else 'office' end,
      'destination', case when away and f.ft is null and not coalesce(h.act, false) then s.destination end,
      'returnAt', case when away and f.ft is null and not coalesce(h.act, false) then public.home_ts(s.return_at) end,
      'leaveType', coalesce(f.ft, h.typ),   -- 종류 이름만(연차·반차·반반차·공가). 시각은 leaveFrom·leaveTo
      'leaveFrom', case when f.ft is null and h.typ is not null then to_char(h.st, 'HH24:MI') end,
      'leaveTo',   case when f.ft is null and h.typ is not null then to_char(h.et, 'HH24:MI') end,
      'leaveActive', (f.ft is not null or coalesce(h.act, false)),
      'updatedByName', ub.name,
      'updatedAt', public.home_ts(s.updated_at),
      'canEdit', true) as j,   -- 내부 직원이면 누구나(위에서 확인)
    -- 이 사람의 다음 바뀌는 시각: 아직 안 온 휴가 시작·끝(시간 단위만), 출장·외근·회의 복귀 시각(오늘 안)
    (select min(x) from (
        select (d + l.start_time) at time zone 'Asia/Seoul' as x from public.leave_requests l
         where l.user_id = u.id and l.status in ('approved', 'manager_approved', 'cancel_pending')
           and d between l.start_date and coalesce(l.end_date, l.start_date)
           and l.days < 1 and l.start_time is not null and l.end_time is not null and l.start_time < l.end_time
        union all
        select (d + l.end_time) at time zone 'Asia/Seoul' from public.leave_requests l
         where l.user_id = u.id and l.status in ('approved', 'manager_approved', 'cancel_pending')
           and d between l.start_date and coalesce(l.end_date, l.start_date)
           and l.days < 1 and l.start_time is not null and l.end_time is not null and l.start_time < l.end_time
        union all
        select s.return_at where away and s.return_at is not null
      ) z where z.x > p_now and z.x < midnight) as nx
  from public.users u
  left join public.teams t on t.id = u.team_id
  left join public.staff_status s on s.user_id = u.id
  left join public.users ub on ub.id = s.updated_by
  -- 복귀 시각이 지나면 사무실. 복귀 시각 없는 외근·회의는 바꾼 그날(한국 날짜)만, 출장은 해제할 때까지
  cross join lateral (select coalesce(case
      when s.status not in ('trip', 'out', 'meet') then false
      when s.return_at is not null then s.return_at > p_now
      when s.status = 'trip' then true
      else (s.updated_at at time zone 'Asia/Seoul')::date = d end, false) as away) z0
  -- 종일 연차(시간 단위가 아닌 승인 연차 — 시각 없는 예전 반차도 여기)
  left join lateral (
    select case when l.type = '연차' and l.days = 0.5 then '반차' when l.type = '연차' and l.days = 0.25 then '반반차' else l.type end as ft from public.leave_requests l
     where l.user_id = u.id and l.status in ('approved', 'manager_approved', 'cancel_pending')
       and d between l.start_date and coalesce(l.end_date, l.start_date)
       and not (l.days < 1 and l.start_time is not null and l.end_time is not null and l.start_time < l.end_time)
     order by l.days desc nulls last limit 1) f on true
  -- 시간 단위 연차: 지금 그 시각 안인 것 → 없으면 가장 가까운 다음 것 → 없으면 가장 늦게 끝난 것
  left join lateral (
    select case when l.type = '연차' and l.days = 0.5 then '반차' when l.type = '연차' and l.days = 0.25 then '반반차' else l.type end as typ, l.start_time as st, l.end_time as et, (nt >= l.start_time and nt < l.end_time) as act
      from public.leave_requests l
     where l.user_id = u.id and l.status in ('approved', 'manager_approved', 'cancel_pending')
       and d between l.start_date and coalesce(l.end_date, l.start_date)
       and l.days < 1 and l.start_time is not null and l.end_time is not null and l.start_time < l.end_time
     order by (nt >= l.start_time and nt < l.end_time) desc,
              (l.start_time > nt) desc,
              case when l.start_time > nt then l.start_time end asc,
              l.end_time desc
     limit 1) h on true
  where u.role in ('employee', 'manager')
    and coalesce(u.leave_eligible, true)
    and (u.leave_date is null or u.leave_date >= d)
    and (p_user is null or u.id = p_user)
  )
  select coalesce(jsonb_agg(r.j order by r.tn nulls last, r.nm), '[]'::jsonb), min(r.nx) into v_staff, v_next from rows r;

  return jsonb_build_object(
    'date', to_char(d, 'YYYY-MM-DD'),
    'staff', v_staff,
    -- 다음에 다시 읽을 시각(휴가 시작·끝 · 복귀 · 자정 중 가장 가까운 것). home-data.js 가 이 시각에 subscribe 로 'today' 를 보낸다.
    'nextChange', public.home_ts(least(coalesce(v_next, midnight), midnight)));
end $$;

drop function if exists public.users_set_work_hours(uuid, time, time);
drop function if exists public.users_work_hours();
drop function if exists public.in_work_hours_of(uuid, timestamptz);
alter table public.app_settings alter column work_hours set default '{"start":"08:00","end":"18:00","days":[1,2,3,4,5]}'::jsonb;
update public.app_settings set work_hours = work_hours || '{"start":"08:00"}'::jsonb where id = 1 and work_hours->>'start' = '09:00';
commit;
