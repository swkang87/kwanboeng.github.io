-- 직원별 근무시간 — 「오늘 사무실」의 「근무시간 외」 표시와 변경 기록에만 쓴다(연차 일수 계산은 그대로).
-- 영향: users 에 칸 2개(비우면 회사 기본) · 회사 기본 08:00 → 09:00 · 함수 2개 바꿈(home_today_at · staff_status_after) · 새 함수 3개.
-- 되돌리기 = 15_work_hours_rollback.sql. 실제 출퇴근 시각은 모으지 않는다.
begin;

alter table public.users add column if not exists work_start time, add column if not exists work_end time;
alter table public.users drop constraint if exists users_work_hours_chk;
alter table public.users add constraint users_work_hours_chk
  check ((work_start is null and work_end is null) or (work_start is not null and work_end is not null and work_start < work_end));
comment on column public.users.work_start is '근무 시작(비우면 회사 기본 app_settings.work_hours)';
comment on column public.users.work_end is '근무 끝(비우면 회사 기본 app_settings.work_hours)';

alter table public.app_settings alter column work_hours set default '{"start":"09:00","end":"18:00","days":[1,2,3,4,5]}'::jsonb;
update public.app_settings set work_hours = work_hours || '{"start":"09:00"}'::jsonb where id = 1 and work_hours->>'start' = '08:00';

-- 그 직원의 근무시간 안인지(요일은 회사 기본)
create or replace function public.in_work_hours_of(p_user uuid, p_at timestamptz)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((
    select (a.work_hours->'days') @> to_jsonb(extract(isodow from k.t)::int)
       and k.t::time >= coalesce(u.work_start, (a.work_hours->>'start')::time)
       and k.t::time <  coalesce(u.work_end, (a.work_hours->>'end')::time)
      from public.users u, public.app_settings a, (select p_at at time zone 'Asia/Seoul' as t) k
     where a.id = 1 and u.id = p_user), false)
$$;
revoke all on function public.in_work_hours_of(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.staff_status_after()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' and (old.status, old.destination, old.return_at) is not distinct from (new.status, new.destination, new.return_at) then
    return null;
  end if;
  if not public.in_work_hours_of(new.user_id, now()) then return null; end if;   -- 그 직원의 근무시간 밖에는 상태만 바뀌고 기록은 남기지 않는다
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
      'workFrom', to_char(w.ws, 'HH24:MI'), 'workTo', to_char(w.we, 'HH24:MI'),   -- 정해 둔 근무시간(직원별 → 없으면 회사 기본)
      'offHours', coalesce(not (w.wd and nt >= w.ws and nt < w.we), false),
      'canEdit', true) as j,   -- 내부 직원이면 누구나(위에서 확인)
    -- 이 사람의 다음 바뀌는 시각: 아직 안 온 휴가 시작·끝(시간 단위만), 출장·외근·회의 복귀 시각, 근무 시작·끝(오늘 안)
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
        union all
        select (d + x.t) at time zone 'Asia/Seoul' from (values (w.ws), (w.we)) x(t) where w.wd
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
  left join public.app_settings c on c.id = 1
  cross join lateral (select coalesce(u.work_start, (c.work_hours->>'start')::time) as ws, coalesce(u.work_end, (c.work_hours->>'end')::time) as we,
                             (c.work_hours->'days') @> to_jsonb(extract(isodow from d)::int) as wd) w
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

-- 직원관리 화면: 보기 · 바꾸기(staff 권한)
create or replace function public.users_work_hours()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (public.is_active_user() and public.has_perm('staff')) then
    raise exception '근무시간을 볼 권한이 없습니다.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'start', (select work_hours->>'start' from public.app_settings where id = 1),
    'end', (select work_hours->>'end' from public.app_settings where id = 1),
    'users', (select coalesce(jsonb_object_agg(id, jsonb_build_array(to_char(work_start, 'HH24:MI'), to_char(work_end, 'HH24:MI'))), '{}'::jsonb)
                from public.users where work_start is not null));
end $$;

create or replace function public.users_set_work_hours(p_user uuid, p_start time, p_end time)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_me uuid; v_my_role text; t record;
begin
  if not (public.is_active_user() and public.has_perm('staff')) then
    raise exception '근무시간을 바꿀 권한이 없습니다.' using errcode = '42501';
  end if;
  select u.id, u.role into v_me, v_my_role from public.users u where u.auth_id = auth.uid() limit 1;
  select u.id, u.role, u.work_start, u.work_end into t from public.users u where u.id = p_user;
  if t.id is null then raise exception '직원을 찾을 수 없습니다.' using errcode = 'P0002'; end if;
  if v_my_role is distinct from 'admin' and (t.role = 'admin' or t.id = v_me) then
    raise exception '관리자 계정과 본인 계정의 근무시간은 관리자만 바꿀 수 있습니다.' using errcode = '42501';
  end if;
  if (p_start is null) <> (p_end is null) or p_start >= p_end then
    raise exception '근무 시작과 끝을 모두 넣고, 끝이 시작보다 늦어야 합니다.' using errcode = '22023';
  end if;
  if (t.work_start, t.work_end) is not distinct from (p_start, p_end) then return; end if;
  update public.users set work_start = p_start, work_end = p_end where id = p_user;
  insert into public.audit_logs (user_id, action, target_id, detail)
  values (v_me, '근무시간변경', p_user, coalesce(to_char(t.work_start, 'HH24:MI') || '~' || to_char(t.work_end, 'HH24:MI'), '회사 기본')
          || ' → ' || coalesce(to_char(p_start, 'HH24:MI') || '~' || to_char(p_end, 'HH24:MI'), '회사 기본'));
end $$;
revoke all on function public.users_work_hours() from public, anon;
revoke all on function public.users_set_work_hours(uuid, time, time) from public, anon;
grant execute on function public.users_work_hours() to authenticated;
grant execute on function public.users_set_work_hours(uuid, time, time) to authenticated;

commit;
