-- 롤백 — 02_apply.sql 전으로 되돌린다.
-- 외근·회의 상태로 있는 줄은 옛 제약에 맞지 않아 사무실로 바꾼다. 새 칸(app_settings.work_hours)·새 표(office_layouts)는 지우지 않고 남긴다(읽는 곳 없음).
-- 화면도 함께: config.js OFFICE_VIEW.ENABLED = false (또는 이전 커밋으로).
begin;
update public.staff_status set status = 'office', destination = null, return_at = null where status in ('out','meet');
alter table public.staff_status drop constraint staff_status_status_check;
alter table public.staff_status add constraint staff_status_status_check check (status in ('office','trip'));
alter table public.staff_status drop constraint staff_status_office_clean;
alter table public.staff_status add constraint staff_status_office_clean check (status = 'trip' or (destination is null and return_at is null));

create or replace function public.staff_status_before()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' then new.user_id := old.user_id; end if;
  new.destination := nullif(btrim(coalesce(new.destination, '')), '');
  if new.status = 'office' then new.destination := null; new.return_at := null; end if;
  new.updated_by := coalesce(public.get_my_user_id(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;
create or replace function public.staff_status_after()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' and (old.status, old.destination, old.return_at) is not distinct from (new.status, new.destination, new.return_at) then
    return null;
  end if;
  insert into public.staff_status_log (user_id, status, destination, return_at, prev_status, prev_destination, prev_return_at, changed_by)
  values (new.user_id, new.status, new.destination, new.return_at,
          case when tg_op = 'UPDATE' then old.status end, case when tg_op = 'UPDATE' then old.destination end,
          case when tg_op = 'UPDATE' then old.return_at end, new.updated_by);
  return null;
end $$;

drop policy staff_status_insert on public.staff_status;
create policy staff_status_insert on public.staff_status for insert to authenticated
  with check ((select public.is_internal_staff()) and (user_id = (select public.get_my_user_id()) or (select public.has_perm('home_manage'))));
drop policy staff_status_update on public.staff_status;
create policy staff_status_update on public.staff_status for update to authenticated
  using ((select public.is_internal_staff()) and (user_id = (select public.get_my_user_id()) or (select public.has_perm('home_manage'))))
  with check ((select public.is_internal_staff()) and (user_id = (select public.get_my_user_id()) or (select public.has_perm('home_manage'))));
drop policy staff_status_log_select on public.staff_status_log;
create policy staff_status_log_select on public.staff_status_log for select to authenticated
  using ((select public.is_internal_staff()) and (user_id = (select public.get_my_user_id()) or (select public.has_perm('home_manage'))));

create or replace function public.home_today_at(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  d  date := (p_now at time zone 'Asia/Seoul')::date;
  nt time := (p_now at time zone 'Asia/Seoul')::time;
  midnight timestamptz := ((p_now at time zone 'Asia/Seoul')::date + 1)::timestamp at time zone 'Asia/Seoul';
  me uuid; mg boolean; v_staff jsonb; v_next timestamptz;
begin
  if not public.is_internal_staff() then raise exception '직원만 볼 수 있습니다.' using errcode = '42501'; end if;
  me := public.get_my_user_id(); mg := public.has_perm('home_manage');

  with rows as (
  select t.name as tn, u.name as nm,
    jsonb_build_object(
      'id', u.id, 'name', u.name, 'team', t.name,
      'status', case when f.ft is not null or h.act then 'leave' when tr then 'trip' else 'office' end,
      'destination', case when tr and f.ft is null and not coalesce(h.act, false) then s.destination end,
      'returnAt', case when tr and f.ft is null and not coalesce(h.act, false) then public.home_ts(s.return_at) end,
      'leaveType', coalesce(f.ft, h.typ),   -- 종류 이름만(연차·반차·반반차·공가). 시각은 leaveFrom·leaveTo
      'leaveFrom', case when f.ft is null and h.typ is not null then to_char(h.st, 'HH24:MI') end,
      'leaveTo',   case when f.ft is null and h.typ is not null then to_char(h.et, 'HH24:MI') end,
      'leaveActive', (f.ft is not null or coalesce(h.act, false)),
      'updatedByName', ub.name,
      'updatedAt', public.home_ts(s.updated_at),
      'canEdit', (u.id = me or mg)) as j,
    -- 이 사람의 다음 바뀌는 시각: 아직 안 온 휴가 시작·끝(시간 단위만), 출장 돌아오는 시각(오늘 안)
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
        select s.return_at where tr and s.return_at is not null
      ) z where z.x > p_now and z.x < midnight) as nx
  from public.users u
  left join public.teams t on t.id = u.team_id
  left join public.staff_status s on s.user_id = u.id
  left join public.users ub on ub.id = s.updated_by
  cross join lateral (select (s.status = 'trip' and (s.return_at is null or s.return_at > p_now)) as tr) z0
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
    -- 다음에 다시 읽을 시각(휴가 시작·끝 · 출장 복귀 · 자정 중 가장 가까운 것). home-data.js 가 이 시각에 subscribe 로 'today' 를 보낸다.
    'nextChange', public.home_ts(least(coalesce(v_next, midnight), midnight)));
end $$;
drop function public.staff_status_target_ok(uuid);
drop function public.in_work_hours(timestamptz);
commit;
