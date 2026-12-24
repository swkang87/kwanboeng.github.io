-- 역할·시각 시험 — 마지막 예외로 전부 되돌아간다. 결과는 오류 문구로 나온다(이름·id 없음).
do $$
declare a_emp uuid; id_emp uuid; id_oth uuid; a_con uuid; id_con uuid; a_in uuid; id_in uuid; id_adm uuid; id_mgr uuid; a_mgr uuid;
  res text := ''; n int; j jsonb; d date := (now() at time zone 'Asia/Seoul')::date; base timestamptz := (d + time '14:20') at time zone 'Asia/Seoul'; isow int := extract(isodow from d); lid uuid; ok boolean;
begin
  -- 관리 권한이 없는 직원 · 다른 직원 · 협력업체 · 비활성(비밀번호 변경 전으로 바꿔 흉내)
  select u.auth_id, u.id into a_emp, id_emp from public.users u where u.role = 'employee' and u.auth_id is not null and public.staff_status_target_ok(u.id) and not public.perm_for_user(u.id, 'home_manage') order by u.id limit 1;
  select u.auth_id, u.id into a_in, id_in from public.users u where u.role = 'employee' and u.auth_id is not null and public.staff_status_target_ok(u.id) and u.id <> id_emp order by u.id desc limit 1;
  select u.id into id_oth from public.users u where public.staff_status_target_ok(u.id) and u.id not in (id_emp, id_in) order by u.id limit 1;
  select u.auth_id, u.id into a_con, id_con from public.users u where u.role = 'contractor' and u.auth_id is not null limit 1;
  select u.auth_id, u.id into a_mgr, id_mgr from public.users u where u.auth_id is not null and public.perm_for_user(u.id, 'home_manage') and coalesce(u.must_change_pw, false) = false and (u.leave_date is null or u.leave_date >= d) limit 1;
  update public.users set must_change_pw = true where id = id_in;
  -- 이 시험이 언제 돌든 「근무시간 중」이 되게
  update public.app_settings set work_hours = jsonb_build_object('start','00:00','end','24:00','days',jsonb_build_array(isow)) where id = 1;

  perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.staff_status (user_id, status, destination, updated_by) values (id_oth, 'out', '시험 현장', id_oth); get diagnostics n = row_count;
  res := res || case when n = 1 and (select updated_by = id_emp from public.staff_status where user_id = id_oth) then 'PASS' else 'FAIL' end || ' 직원이 남의 상태 변경 · 바꾼 사람 위조 안 됨' || E'\n';
  update public.staff_status set status = 'meet', destination = '회의실' where user_id = id_oth; get diagnostics n = row_count;
  res := res || case when n = 1 then 'PASS' else 'FAIL' end || ' 직원이 남의 상태 다시 변경' || E'\n';
  select count(*) into n from public.staff_status_log where user_id = id_oth and changed_by = id_emp;
  res := res || case when n = 2 then 'PASS' else 'FAIL ' || n end || ' 근무시간 중 변경 2건 기록 · 직원이 봄' || E'\n';
  begin update public.staff_status_log set status = 'office'; res := res || 'FAIL 기록 수정됨' || E'\n'; exception when insufficient_privilege then res := res || 'PASS 기록 수정 거부' || E'\n'; end;
  begin delete from public.staff_status_log; res := res || 'FAIL 기록 삭제됨' || E'\n'; exception when insufficient_privilege then res := res || 'PASS 기록 삭제 거부' || E'\n'; end;
  begin insert into public.staff_status_log (user_id, status) values (id_oth, 'out'); res := res || 'FAIL 기록 직접 추가됨' || E'\n'; exception when insufficient_privilege then res := res || 'PASS 기록 직접 추가 거부' || E'\n'; end;
  begin insert into public.staff_status (user_id, status) values (id_con, 'out'); res := res || 'FAIL 협력업체 대상 허용' || E'\n'; exception when insufficient_privilege then res := res || 'PASS 협력업체를 대상으로 변경 거부' || E'\n'; end;
  begin insert into public.staff_status (user_id, status) values (id_emp, 'leave'); res := res || 'FAIL 휴가 직접 설정됨' || E'\n'; exception when check_violation then res := res || 'PASS 휴가 직접 설정 거부' || E'\n'; end;
  begin insert into public.office_layouts (name, layout) values ('시험', '{"seats":[]}'); res := res || 'FAIL 직원이 자리 배치 추가' || E'\n'; exception when insufficient_privilege then res := res || 'PASS 직원의 자리 배치 추가 거부' || E'\n'; end;
  j := public.home_today();
  res := res || case when (select bool_and((s->>'canEdit')::boolean and s ? 'position') from jsonb_array_elements(j->'staff') s) then 'PASS' else 'FAIL' end || ' home_today canEdit · position' || E'\n';
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub', a_mgr, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.office_layouts (name, layout) values ('시험', '{"seats":[]}') returning id into lid;
  res := res || case when lid is not null then 'PASS' else 'FAIL' end || ' home_manage 는 자리 배치 추가' || E'\n';
  execute 'reset role';

  if a_con is null then res := res || 'SKIP 로그인 연결된 협력업체 계정 없음' || E'\n'; else
    perform set_config('request.jwt.claims', json_build_object('sub', a_con, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin insert into public.staff_status (user_id, status) values (id_emp, 'out'); res := res || 'FAIL 협력업체 변경됨' || E'\n'; exception when insufficient_privilege then res := res || 'PASS 협력업체 추가 거부' || E'\n'; end;
    update public.staff_status set status = 'office' where user_id = id_oth; get diagnostics n = row_count;
    res := res || case when n = 0 and (select count(*) from public.staff_status_log) = 0 and (select count(*) from public.office_layouts) = 0 then 'PASS' else 'FAIL' end || ' 협력업체 수정 0행 · 기록·배치 0행' || E'\n';
    execute 'reset role';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a_in, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin insert into public.staff_status (user_id, status) values (id_in, 'out'); res := res || 'FAIL 비활성 변경됨' || E'\n'; exception when insufficient_privilege then res := res || 'PASS 비활성 계정 추가 거부' || E'\n'; end;
  update public.staff_status set status = 'office' where user_id = id_oth; get diagnostics n = row_count;
  res := res || case when n = 0 and (select count(*) from public.staff_status_log) = 0 then 'PASS' else 'FAIL' end || ' 비활성 계정 수정 0행 · 기록 0행' || E'\n';
  execute 'reset role';

  -- 근무시간 밖: 상태는 바뀌고 기록은 그대로
  update public.app_settings set work_hours = jsonb_build_object('start','00:00','end','24:00','days',jsonb_build_array(isow % 7 + 1)) where id = 1;
  perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
  select count(*) into n from public.staff_status_log;
  execute 'set local role authenticated';
  update public.staff_status set status = 'out', destination = null, return_at = null where user_id = id_oth;
  execute 'reset role';
  res := res || case when (select count(*) from public.staff_status_log) = n and (select status = 'out' from public.staff_status where user_id = id_oth) then 'PASS' else 'FAIL' end || ' 근무시간 밖 변경 = 상태만 바뀜' || E'\n';

  -- 근무시간 경계(칸 기본값으로)
  update public.app_settings set work_hours = default where id = 1;
  select public.in_work_hours('2026-12-28 09:00+09') and public.in_work_hours('2026-12-28 17:59:59+09') and not public.in_work_hours('2026-12-28 18:00+09')
     and not public.in_work_hours('2026-12-28 08:59:59+09') and not public.in_work_hours('2026-12-26 10:00+09') and not public.in_work_hours('2026-12-27 10:00+09') into ok;
  res := res || case when ok then 'PASS' else 'FAIL' end || ' 월 09:00·17:59 남음, 18:00·08:59·토·일 안 남음' || E'\n';

  -- 상태 판정(현재 시각 대신 p_now 로). 그 사람의 진짜 휴가는 비켜 두고 시험용 반차만
  update public.leave_requests set status = 'rejected' where user_id = id_oth and d + 1 >= start_date and d <= coalesce(end_date, start_date);
  select x.s->>'status' = 'out' and x.s->>'destination' is null into ok from (select public.home_today_at(id_oth, base)->'staff'->0 s) x;
  res := res || case when ok then 'PASS' else 'FAIL' end || ' 복귀 시각 없는 외근 = 오늘은 외근' || E'\n';
  select public.home_today_at(id_oth, ((d+1)::timestamp) at time zone 'Asia/Seoul')->'staff'->0->>'status' = 'office' into ok;
  res := res || case when ok then 'PASS' else 'FAIL' end || ' 복귀 시각 없는 외근 = 다음 날 0시부터 사무실' || E'\n';
  update public.staff_status set status = 'meet', destination = '회의실', return_at = base + interval '40 min' where user_id = id_oth;
  select public.home_today_at(id_oth, base) into j;
  res := res || case when j->'staff'->0->>'status' = 'meet' and (j->>'nextChange')::timestamptz = base + interval '40 min' and public.home_today_at(id_oth, base + interval '40 min')->'staff'->0->>'status' = 'office' then 'PASS' else 'FAIL' end || ' 회의 = 끝나는 시각에 사무실 · nextChange' || E'\n';
  update public.staff_status set status = 'trip', destination = '시험', return_at = base + interval '1 day' where user_id = id_oth;
  res := res || case when public.home_today_at(id_oth, base + interval '20 hours')->'staff'->0->>'status' = 'trip' then 'PASS' else 'FAIL' end || ' 출장은 다음 날에도 이어짐' || E'\n';
  update public.staff_status set status = 'out', destination = '시험', return_at = (d + time '20:00') at time zone 'Asia/Seoul' where user_id = id_oth;
  insert into public.leave_requests (user_id, type, start_date, end_date, days, status, start_time, end_time) values (id_oth, '연차', d, d, 0.5, 'approved', '14:00', '18:00');
  select public.home_today_at(id_oth, base - interval '1 hour')->'staff'->0->>'status' = 'out'
     and public.home_today_at(id_oth, base)->'staff'->0->>'status' = 'leave' and public.home_today_at(id_oth, base)->'staff'->0->>'destination' is null
     and public.home_today_at(id_oth, (d + time '18:00') at time zone 'Asia/Seoul')->'staff'->0->>'status' = 'out' into ok;
  res := res || case when ok then 'PASS' else 'FAIL' end || ' 반차 시간 전 외근 · 시간 중 휴가 · 끝나면 외근' || E'\n';
  -- 상태를 입력한 적 없는 사람 = 사무실 + 반차 예정 시각
  update public.leave_requests set status = 'rejected' where user_id = id_emp and d between start_date and coalesce(end_date, start_date);
  insert into public.leave_requests (user_id, type, start_date, end_date, days, status, start_time, end_time) values (id_emp, '연차', d, d, 0.5, 'approved', '14:00', '18:00');
  select x.s->>'status' = 'office' and x.s->>'leaveFrom' = '14:00' and not (x.s->>'leaveActive')::boolean and not exists (select 1 from public.staff_status where user_id = id_emp)
    into ok from (select public.home_today_at(id_emp, base - interval '1 hour')->'staff'->0 s) x;
  res := res || case when ok then 'PASS' else 'FAIL' end || ' 입력 없음 = 사무실 · 반차 예정 시각' || E'\n';
  raise exception 'TEST(전부 되돌림)%', E'\n' || res;
end $$;
