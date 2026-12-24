-- 홈 「오늘 사무실」 적용 (2026-12-24)
-- 영향: staff_status(상태값 out·meet, 직원 누구나 바꿈, 대상 확인) · staff_status_log(직원 누구나 봄, 근무시간 중 변경만 남음)
--       · home_today_at(out·meet·직급·canEdit) · app_settings.work_hours(새 칸) · office_layouts(새 표). 기존 행을 지우거나 바꾸지 않음.
begin;

-- 1) 근무시간 설정(요일 1=월 … 7=일). 회사마다 다르면 이 값만 바꾼다. 비우면 변경 기록을 남기지 않는다.
alter table public.app_settings add column if not exists work_hours jsonb
  not null default '{"start":"09:00","end":"18:00","days":[1,2,3,4,5]}'::jsonb;
comment on column public.app_settings.work_hours is '근무시간(한국시간) — 직원 상태 변경 기록(staff_status_log)을 남기는 시간. start 이상 end 미만, days 1=월 … 7=일';

create or replace function public.in_work_hours(p_at timestamptz)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((
    select (a.work_hours->'days') @> to_jsonb(extract(isodow from k.t)::int)
       and k.t::time >= (a.work_hours->>'start')::time
       and k.t::time <  (a.work_hours->>'end')::time
      from public.app_settings a, (select p_at at time zone 'Asia/Seoul' as t) k
     where a.id = 1), false)
$$;
revoke all on function public.in_work_hours(timestamptz) from public, anon, authenticated;

-- 2) 상태값
alter table public.staff_status drop constraint staff_status_status_check;
alter table public.staff_status add constraint staff_status_status_check check (status in ('office','trip','out','meet'));
alter table public.staff_status drop constraint staff_status_office_clean;
alter table public.staff_status add constraint staff_status_office_clean
  check (status in ('trip','out','meet') or (destination is null and return_at is null));

-- 3) 누구나 바꿈 + 대상은 「오늘 현황」에 나오는 사람(재직 · 연차 대상 직원·팀장)
create or replace function public.staff_status_target_ok(p_user uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.users u
    where u.id = p_user and u.role in ('employee','manager') and coalesce(u.leave_eligible, true)
      and (u.leave_date is null or u.leave_date >= (now() at time zone 'Asia/Seoul')::date))
$$;
revoke all on function public.staff_status_target_ok(uuid) from public, anon;
grant execute on function public.staff_status_target_ok(uuid) to authenticated;

create or replace function public.staff_status_before()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' then new.user_id := old.user_id; end if;
  new.destination := nullif(btrim(coalesce(new.destination, '')), '');
  if new.status = 'office' then new.destination := null; new.return_at := null; end if;
  -- 외래키 정리(updated_by 비움)처럼 상태가 그대로인 고치기는 대상을 확인하지 않는다
  if tg_op = 'INSERT' or (old.status, old.destination, old.return_at) is distinct from (new.status, new.destination, new.return_at) then
    if not public.staff_status_target_ok(new.user_id) then
      raise exception '재직 중인 직원의 상태만 바꿀 수 있습니다.' using errcode = '42501';
    end if;
  end if;
  new.updated_by := coalesce(public.get_my_user_id(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;

drop policy staff_status_insert on public.staff_status;
create policy staff_status_insert on public.staff_status for insert to authenticated
  with check ((select public.is_internal_staff()));
drop policy staff_status_update on public.staff_status;
create policy staff_status_update on public.staff_status for update to authenticated
  using ((select public.is_internal_staff())) with check ((select public.is_internal_staff()));

-- 4) 변경 기록: 직원 누구나 보기, 근무시간 중 바뀐 것만
drop policy staff_status_log_select on public.staff_status_log;
create policy staff_status_log_select on public.staff_status_log for select to authenticated
  using ((select public.is_internal_staff()));
create index if not exists staff_status_log_user_at_idx on public.staff_status_log (user_id, changed_at desc);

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

-- 5) 오늘 현황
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

-- 6) 자리 배치(회사마다 한 벌만 사용 중). 지우기 권한은 두지 않는다(is_active 끄기)
create table if not exists public.office_layouts (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 60),
  layout     jsonb not null check (jsonb_typeof(layout) = 'object' and jsonb_typeof(layout->'seats') = 'array'),
  is_active  boolean not null default false,
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create unique index if not exists office_layouts_one_active on public.office_layouts (is_active) where is_active;
alter table public.office_layouts enable row level security;
revoke all on public.office_layouts from public, anon, authenticated;
grant select on public.office_layouts to authenticated;
grant insert (name, layout, is_active), update (name, layout, is_active) on public.office_layouts to authenticated;
drop policy if exists office_layouts_select on public.office_layouts;
create policy office_layouts_select on public.office_layouts for select to authenticated using ((select public.is_internal_staff()));
drop policy if exists office_layouts_insert on public.office_layouts;
create policy office_layouts_insert on public.office_layouts for insert to authenticated with check ((select public.has_perm('home_manage')));
drop policy if exists office_layouts_update on public.office_layouts;
create policy office_layouts_update on public.office_layouts for update to authenticated
  using ((select public.has_perm('home_manage'))) with check ((select public.has_perm('home_manage')));
create or replace function public.office_layouts_touch()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  new.updated_by := coalesce(public.get_my_user_id(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.office_layouts_touch() from public, anon, authenticated;
create or replace trigger office_layouts_touch_trg before insert or update on public.office_layouts
  for each row execute function public.office_layouts_touch();

commit;
