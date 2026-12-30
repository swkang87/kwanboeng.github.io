-- 역할 시험 — 마지막에 예외를 던져 전부 되돌린다(결과 = 예외 글). 읽는 사용자 칸은 id·auth_id·role·team_id 뿐, 시험 연차는 이 안에서 만들고 사라진다.
-- 적용 전에 돌리려면 02_apply.sql 의 begin/commit 을 뺀 본문을 이 앞에 붙여 한 트랜잭션으로 보낸다.
do $t$
declare
  e record; m record; a record; o record; ct record; g record;
  l1 uuid; l2 uuid; l3 uuid; l4 uuid; l5 uuid; l6 uuid; c leave_certs; c2 leave_certs; n int; n0 int; v text; j jsonb;
  d date := (now() at time zone 'Asia/Seoul')::date; pass int := 0; fail int := 0; out text := '';
  roles0 text; roles1 text;
begin
  select md5(string_agg(id::text || role || coalesce(team_id::text, ''), ',' order by id)) into roles0 from users;
  -- e 일반 직원(권한 없음) · o 다른 일반 직원 · m 팀장 · a 관리자 · g 관리팀 직원(leave_cert 있음) · ct 협력업체
  select id, auth_id, team_id into e from users u where role = 'employee' and auth_id is not null and leave_date is null and not coalesce(must_change_pw,false) and not coalesce(must_change_id,false) and not perm_for_user(u.id,'leave_cert') order by id limit 1;
  select id, auth_id into o from users u where role = 'employee' and auth_id is not null and leave_date is null and not coalesce(must_change_pw,false) and not coalesce(must_change_id,false) and not perm_for_user(u.id,'leave_cert') and u.id <> e.id order by id limit 1;
  select id, auth_id into m from users where role = 'manager' order by id limit 1;
  select id, auth_id into a from users where role = 'admin' and auth_id is not null order by id limit 1;
  select id, auth_id into g from users u where role <> 'admin' and auth_id is not null and leave_date is null and perm_for_user(u.id,'leave_cert') order by id limit 1;
  select id, auth_id into ct from users where role = 'contractor' and auth_id is not null order by id limit 1;

  insert into leave_requests (user_id, type, start_date, end_date, days, reason, status) values (e.id, '연차', d - 5, d - 4, 2, '시험 사유', 'approved') returning id into l1;
  insert into leave_requests (user_id, type, start_date, end_date, days, reason, status) values (e.id, '연차', d - 3, d - 3, 1, '  ', 'approved') returning id into l2;
  insert into leave_requests (user_id, type, start_date, end_date, days, reason, status) values (e.id, '연차', d, d, 1, 'x', 'approved') returning id into l3;
  insert into leave_requests (user_id, type, start_date, end_date, days, reason, status) values (e.id, '연차', d - 9, d - 9, 1, 'x', 'pending') returning id into l4;
  insert into leave_requests (user_id, type, start_date, end_date, days, reason, status) values (o.id, '연차', d - 5, d - 5, 1, 'x', 'approved') returning id into l5;
  insert into leave_requests (user_id, type, start_date, end_date, days, reason, status) values (e.id, '공가', d - 7, d - 7, 1, 'x', 'approved') returning id into l6;
  insert into audit_logs (user_id, action, target_id) values (m.id, '1차승인', l1), (a.id, '최종승인', l1), (e.id, '최종승인', l2), (o.id, '최종승인', l2);  -- l2 = 자격 없는 가짜 줄뿐

  perform set_config('request.jwt.claims', json_build_object('sub', e.auth_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- 확인서가 생기기 전 도장
  select count(*) into n0 from leave_certs;
  if n0 = 0 and leave_cert_seal_path() is null then pass := pass+1; else fail := fail+1; out := out||' / FAIL 확인서 없는데 도장'; end if;
  c := leave_cert_issue('single', l1);
  if c.cert_no ~ ('^연차-' || extract(year from d) || '-\d{3}$') then pass := pass+1; else fail := fail+1; out := out||' / FAIL 번호 '||c.cert_no; end if;
  j := c.content -> 'items' -> 0;
  if j ->> 'reason' = '시험 사유' and j -> 'first' ->> 'role' = 'manager' and j -> 'final' ->> 'role' = 'admin' then pass := pass+1; else fail := fail+1; out := out||' / FAIL 결재 내용'; end if;
  c2 := leave_cert_issue('single', l1);
  if c2.id = c.id then pass := pass+1; else fail := fail+1; out := out||' / FAIL 같은 날 다시 = 같은 번호'; end if;
  c2 := leave_cert_issue('single', l2); j := c2.content -> 'items' -> 0;
  if c2.seq = c.seq + 1 then pass := pass+1; else fail := fail+1; out := out||' / FAIL 다음 번호'; end if;
  if jsonb_typeof(j->'final') = 'null' and jsonb_typeof(j->'reason') = 'null' then pass := pass+1; else fail := fail+1; out := out||' / FAIL 자격 없는 기록·빈 사유'; end if;
  begin perform leave_cert_issue('single', l3); fail := fail+1; out := out||' / FAIL 오늘 연차'; exception when invalid_parameter_value then pass := pass+1; end;
  begin perform leave_cert_issue('single', l4); fail := fail+1; out := out||' / FAIL 대기 연차'; exception when invalid_parameter_value then pass := pass+1; end;
  begin perform leave_cert_issue('single', l5); fail := fail+1; out := out||' / FAIL 남의 연차'; exception when insufficient_privilege then pass := pass+1; end;
  begin perform leave_cert_issue('single', gen_random_uuid()); fail := fail+1; out := out||' / FAIL 없는 연차'; exception when insufficient_privilege then pass := pass+1; end;
  begin perform leave_cert_issue('year', null, o.id, extract(year from d)::int); fail := fail+1; out := out||' / FAIL 남의 한 해'; exception when insufficient_privilege then pass := pass+1; end;
  begin perform leave_cert_issue('year', null, e.id, 1999); fail := fail+1; out := out||' / FAIL 없는 해'; exception when invalid_parameter_value then pass := pass+1; end;
  begin perform leave_cert_issue('etc', l1); fail := fail+1; out := out||' / FAIL 종류'; exception when invalid_parameter_value then pass := pass+1; end;
  c2 := leave_cert_issue('year', null, e.id, extract(year from d - 5)::int);
  if not exists (select 1 from jsonb_array_elements(c2.content->'items') x where x->>'id' in (l3::text, l4::text, l6::text) or x->>'type' <> '연차')
     and exists (select 1 from jsonb_array_elements(c2.content->'items') x where x->>'id' = l1::text)
     and (c2.content->>'days')::numeric = (select sum((x->>'days')::numeric) from jsonb_array_elements(c2.content->'items') x)
    then pass := pass+1; else fail := fail+1; out := out||' / FAIL 한 해 내용'; end if;
  c2 := leave_cert_issue('single', l6);
  if c2.content->'items'->0->>'type' = '공가' then pass := pass+1; else fail := fail+1; out := out||' / FAIL 공가'; end if;
  if leave_cert_seal_path() is not null then pass := pass+1; else fail := fail+1; out := out||' / FAIL 발급 뒤 도장'; end if;
  select count(*) into n from storage.objects where bucket_id = 'seals';
  if n = 1 then pass := pass+1; else fail := fail+1; out := out||' / FAIL 보이는 도장 '||n; end if;
  begin insert into leave_certs (year,seq,cert_no,kind,user_id,use_year,content,issued_on,issued_by,issued_by_name) values (1,1,'x','year',e.id,1,'{}',d,e.id,'x'); fail := fail+1; out := out||' / FAIL 직접 넣기'; exception when insufficient_privilege then pass := pass+1; end;
  begin update leave_certs set cert_no = 'x'; fail := fail+1; out := out||' / FAIL 직접 고치기'; exception when insufficient_privilege then pass := pass+1; end;
  begin delete from leave_certs; fail := fail+1; out := out||' / FAIL 직접 지우기'; exception when insufficient_privilege then pass := pass+1; end;
  begin perform leave_cert_item(l5); fail := fail+1; out := out||' / FAIL 내부 함수'; exception when insufficient_privilege then pass := pass+1; end;
  reset role;

  -- 다른 직원: 남의 확인서 안 보임
  perform set_config('request.jwt.claims', json_build_object('sub', o.auth_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from leave_certs;
  if n = 0 then pass := pass+1; else fail := fail+1; out := out||' / FAIL 남의 기록 '||n; end if;
  reset role;

  -- 관리팀 · 관리자: 남의 것 발급, 전체 기록
  if g.id is null then out := out||' / 관리팀 계정 없음(건너뜀)'; else
    perform set_config('request.jwt.claims', json_build_object('sub', g.auth_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    c2 := leave_cert_issue('single', l5);
    if c2.issued_by = g.id and c2.user_id = o.id and (select count(*) from leave_certs) >= 5 then pass := pass+1; else fail := fail+1; out := out||' / FAIL 관리팀'; end if;
    reset role;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a.auth_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  c2 := leave_cert_issue('single', l1);
  if c2.issued_by = a.id and c2.id <> c.id then pass := pass+1; else fail := fail+1; out := out||' / FAIL 관리자'; end if;
  reset role;

  if ct.id is null then out := out||' / 협력업체 계정 없음(건너뜀)'; else
    perform set_config('request.jwt.claims', json_build_object('sub', ct.auth_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform leave_cert_issue('single', l1); fail := fail+1; out := out||' / FAIL 협력업체 발급'; exception when insufficient_privilege then pass := pass+1; end;
    select count(*) into n from leave_certs;
    if n = 0 and leave_cert_seal_path() is null then pass := pass+1; else fail := fail+1; out := out||' / FAIL 협력업체 보기'; end if;
    reset role;
  end if;
  set local role anon;
  begin perform leave_cert_issue('single', l1); fail := fail+1; out := out||' / FAIL 비로그인 발급'; exception when insufficient_privilege then pass := pass+1; end;
  begin perform 1 from leave_certs; fail := fail+1; out := out||' / FAIL 비로그인 보기'; exception when insufficient_privilege then pass := pass+1; end;
  reset role;
  select md5(string_agg(id::text || role || coalesce(team_id::text, ''), ',' order by id)) into roles1 from users;
  if roles0 = roles1 then pass := pass+1; else fail := fail+1; out := out||' / FAIL 역할 바뀜'; end if;
  raise exception 'TEST_RESULT pass=% fail=% %', pass, fail, out;
end $t$;
