-- 역할·시각 시험 — 마지막 예외로 전부 되돌아간다. 결과는 오류 문구로 나온다(이름·id 없음).
do $$
declare a_adm uuid; id_adm uuid; a_mgr uuid; id_mgr uuid; a_emp uuid; id_emp uuid; id_x uuid; res text := ''; j jsonb; n int; m int;
  mon date := date_trunc('week', now() at time zone 'Asia/Seoul')::date + 28;   -- 연차가 없을 만한 앞날의 월요일
  function_ok boolean;
begin
  select u.auth_id, u.id into a_adm, id_adm from public.users u where u.role = 'admin' and u.auth_id is not null and not coalesce(u.must_change_pw, false) and not coalesce(u.must_change_id, false) limit 1;
  select u.auth_id, u.id into a_mgr, id_mgr from public.users u where u.role <> 'admin' and u.auth_id is not null and public.perm_for_user(u.id, 'staff') and (u.leave_date is null) limit 1;
  select u.auth_id, u.id into a_emp, id_emp from public.users u where u.role = 'employee' and u.auth_id is not null and public.staff_status_target_ok(u.id) and not public.perm_for_user(u.id, 'staff') order by u.id limit 1;
  select u.id into id_x from public.users u where public.staff_status_target_ok(u.id) and u.id not in (id_emp, id_mgr) and u.role in ('employee', 'manager') order by u.id limit 1;
  update public.leave_requests set status = 'rejected' where user_id in (id_x, id_emp) and mon between start_date and coalesce(end_date, start_date);
  update public.staff_status set status = 'office' where user_id in (id_x, id_emp);
  update public.users set work_start = null, work_end = null where id in (id_x, id_emp);

  -- 권한
  perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.users_work_hours(); res := res || 'FAIL 직원이 목록 봄' || E'\n'; exception when insufficient_privilege then res := res || 'PASS 직원은 목록 거부' || E'\n'; end;
  begin perform public.users_set_work_hours(id_x, '10:00', '16:00'); res := res || 'FAIL 직원이 바꿈' || E'\n'; exception when insufficient_privilege then res := res || 'PASS 직원은 바꾸기 거부' || E'\n'; end;
  begin update public.users set work_start = '10:00', work_end = '11:00' where id = id_emp; get diagnostics n = row_count;
    res := res || case when n = 0 then 'PASS' else 'FAIL' end || ' 직원이 본인 칸 직접 고치기' || E'\n';
  exception when insufficient_privilege then res := res || 'PASS 직원이 본인 칸 직접 고치기 거부' || E'\n'; end;
  begin perform public.in_work_hours_of(id_x, now()); res := res || 'FAIL 내부 함수 호출됨' || E'\n'; exception when insufficient_privilege then res := res || 'PASS 내부 함수 직접 호출 거부' || E'\n'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a_mgr, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.users_set_work_hours(id_mgr, '10:00', '16:00'); res := res || 'FAIL 본인 근무시간 바꿈' || E'\n'; exception when insufficient_privilege then res := res || 'PASS 관리팀도 본인 것은 거부' || E'\n'; end;
  perform public.users_set_work_hours(id_x, '10:00', '16:00');
  begin perform public.users_set_work_hours(id_x, '16:00', '10:00'); res := res || 'FAIL 거꾸로 된 시간' || E'\n'; exception when invalid_parameter_value then res := res || 'PASS 거꾸로 된 시간 거부' || E'\n'; end;
  begin perform public.users_set_work_hours(id_x, '10:00', null); res := res || 'FAIL 한쪽만' || E'\n'; exception when invalid_parameter_value then res := res || 'PASS 한쪽만 넣기 거부' || E'\n'; end;
  j := public.users_work_hours();
  res := res || case when j->>'start' = '09:00' and j->>'end' = '18:00' and j->'users'->id_x::text = '["10:00", "16:00"]' then 'PASS' else 'FAIL' end || ' 목록 = 회사 기본 + 그 직원' || E'\n';
  execute 'reset role';
  select count(*) into n from public.audit_logs where action = '근무시간변경' and target_id = id_x and user_id = id_mgr and detail = '회사 기본 → 10:00~16:00';
  res := res || case when n = 1 then 'PASS' else 'FAIL' end || ' 바꾼 기록 1줄' || E'\n';

  -- 시각별 표시: x = 10~16시, emp = 회사 기본 9~18시
  perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
  select bool_and((public.home_today_at(t.who, (mon + t.dd + t.tm) at time zone 'Asia/Seoul')->'staff'->0->>'offHours')::boolean = t.want) into function_ok
    from (values (id_x, 0, time '09:59', true), (id_x, 0, '10:00', false), (id_x, 0, '15:59', false), (id_x, 0, '16:00', true),
                 (id_emp, 0, '08:59', true), (id_emp, 0, '09:00', false), (id_emp, 0, '17:59', false), (id_emp, 0, '18:00', true),
                 (id_x, 5, '12:00', true), (id_emp, 6, '12:00', true)) t(who, dd, tm, want);
  res := res || case when function_ok then 'PASS' else 'FAIL' end || ' 근무 시작·끝 경계 · 주말' || E'\n';
  j := public.home_today_at(id_x, (mon + time '12:00') at time zone 'Asia/Seoul');
  res := res || case when (j->>'nextChange')::timestamptz = (mon + time '16:00') at time zone 'Asia/Seoul' and j->'staff'->0->>'workFrom' = '10:00' and j->'staff'->0->>'workTo' = '16:00' then 'PASS' else 'FAIL' end || ' 다음 바뀌는 시각 = 퇴근' || E'\n';
  update public.staff_status set status = 'trip', destination = '시험', return_at = null where user_id = id_x;
  if not found then insert into public.staff_status (user_id, status, destination) values (id_x, 'trip', '시험'); end if;
  res := res || case when public.home_today_at(id_x, (mon + time '20:00') at time zone 'Asia/Seoul')->'staff'->0->>'status' = 'trip' then 'PASS' else 'FAIL' end || ' 근무시간 밖에도 출장은 그대로' || E'\n';

  -- 변경 기록: 그 직원의 근무시간 기준(지금이 안이 되게 / 밖이 되게)
  update public.app_settings set work_hours = jsonb_build_object('start','00:00','end','24:00','days','[1,2,3,4,5,6,7]'::jsonb) where id = 1;
  select count(*) into n from public.staff_status_log where user_id = id_x;
  update public.users set work_start = null, work_end = null where id = id_x;
  update public.staff_status set status = 'out', destination = '가' where user_id = id_x;
  select count(*) into m from public.staff_status_log where user_id = id_x;
  res := res || case when m = n + 1 then 'PASS' else 'FAIL' end || ' 근무시간 안 = 기록' || E'\n';
  if (now() at time zone 'Asia/Seoul')::time < '12:00' then update public.users set work_start = '23:00', work_end = '23:30' where id = id_x;
  else update public.users set work_start = '00:00', work_end = '00:30' where id = id_x; end if;
  update public.staff_status set destination = '나' where user_id = id_x;
  select count(*) into m from public.staff_status_log where user_id = id_x;
  res := res || case when m = n + 1 then 'PASS' else 'FAIL' end || ' 본인 근무시간 밖 = 기록 없음' || E'\n';
  raise exception 'TEST(전부 되돌림)%', E'\n' || res;
end $$;
