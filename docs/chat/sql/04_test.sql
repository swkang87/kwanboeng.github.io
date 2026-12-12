-- =====================================================================
-- 프로젝트 대화 1차 — 시험 (2026-12-12)
-- 두 부분 모두 DO 블록 하나이고 마지막에 예외를 일으켜 전부 되돌린다(결과는 예외 메시지로 회수).
-- 대상 계정 선정은 users 의 id · auth_id · role 과 판정 함수(chat_user_ok · is_active_user) 결과만 쓴다(이름 등 조회 없음).
-- =====================================================================

-- ── A. 동치 점검 — 적용 전·후 각각 실행해 같은지 본다 ─────────────────
--   계정마다 my_project_ids() · my_project_peer_ids() 결과 해시 + 보이는 project_members 행 수 (계정은 id 해시 앞 6자리)
do $a$
declare r record; o text := ''; h1 text; h2 text; c3 int;
begin
  for r in select id, auth_id from public.users where auth_id is not null order by id loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.auth_id, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select md5(coalesce(string_agg(x::text, ',' order by x), '')) into h1 from public.my_project_ids() as t(x);
    select md5(coalesce(string_agg(x::text, ',' order by x), '')) into h2 from public.my_project_peer_ids() as t(x);
    select count(*) into c3 from public.project_members;
    execute 'reset role';
    o := o || left(md5(r.id::text), 6) || ':' || left(h1, 8) || '/' || left(h2, 8) || '/' || c3 || ' ';
  end loop;
  raise exception 'EQUIV %', o;
end $a$;

-- ── B. 기능 시험 (적용 뒤) ───────────────────────────────────────────
do $b$
declare
  res text := '';
  a_emp uuid; u_emp uuid; a_pm uuid; u_pm uuid; a_oth uuid; u_oth uuid; a_adm uuid; u_adm uuid;
  a_con uuid; u_con uuid; a_ina uuid; u_ina uuid;
  v_p uuid; v_p2 uuid; v_id uuid; v_id2 uuid; v_id3 uuid; v_cnt int; v_cnt2 int; v_j jsonb; v_t timestamptz; v_t2 timestamptz;
  v_act text; e_state text; e_msg text; v_q0 bigint; v_q1 bigint; v_q2 bigint; v_subs boolean; v_txt text; r record;
  bs text := chr(92);
  n_pass int; n_fail int;
begin
  -- 대상 선정 ---------------------------------------------------------
  select p.id, p.pm_id into v_p, u_pm from public.projects p
   where p.status = '진행중' and p.pm_id is not null and public.chat_user_ok(p.pm_id) order by p.id limit 1;
  select auth_id into a_pm from public.users where id = u_pm;
  select u.id, u.auth_id into u_emp, a_emp from public.users u
   where u.role in ('employee', 'manager') and public.chat_user_ok(u.id) and u.id <> u_pm
     and not exists (select 1 from public.project_members m where m.project_id = v_p and m.user_id = u.id) order by u.id limit 1;
  select u.id, u.auth_id into u_oth, a_oth from public.users u
   where u.role in ('employee', 'manager') and public.chat_user_ok(u.id) and u.id not in (u_pm, u_emp)
     and not exists (select 1 from public.project_members m where m.project_id = v_p and m.user_id = u.id) order by u.id limit 1;
  select id, auth_id into u_adm, a_adm from public.users where role = 'admin' and auth_id is not null limit 1;
  select u.id, u.auth_id into u_ina, a_ina from public.users u
   where u.role in ('employee', 'manager') and u.auth_id is not null and not public.chat_user_ok(u.id) order by u.id limit 1;
  for r in select id, auth_id from public.users where role = 'contractor' and auth_id is not null order by id loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.auth_id, 'role', 'authenticated')::text, true);
    if public.is_active_user() then u_con := r.id; a_con := r.auth_id; exit; end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  if u_con is null then select id, auth_id into u_con, a_con from public.users where role = 'contractor' and auth_id is not null order by id limit 1; end if;
  select p.id into v_p2 from public.projects p where p.id <> v_p order by p.id limit 1;
  update public.app_settings set chat = coalesce(chat, '{}'::jsonb) || '{"push": false}'::jsonb where id = 1;
  res := res || E'\n' || '대상: 직원 ' || (u_emp is not null) || ' · PM ' || (u_pm is not null) || ' · 다른 직원 ' || (u_oth is not null)
         || ' · 관리자 ' || (u_adm is not null) || ' · 협력업체 ' || (u_con is not null) || ' · 비활성 ' || (u_ina is not null) || ' · 용역 ' || (v_p is not null);

  -- T01 직원 읽기 --------------------------------------------------------
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select count(*) into v_cnt from public.chat_messages;
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T01 | 직원 | 메시지 읽기 | 허용 | ' || v_act || ' | ' || case when v_act = '허용' then 'PASS' else 'FAIL' end;

  -- T02 직원 글쓰기(비참여 용역) ------------------------------------------
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    insert into public.chat_messages (project_id, kind, body) values (v_p, 'text', '  시험 메시지 1  ') returning id into v_id;
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate, e_msg = message_text; v_act := '거부(' || e_state || ' ' || left(e_msg, 50) || ')'; end;
  res := res || E'\n' || 'T02 | 직원 | 비참여 용역에 글쓰기 | 허용 | ' || v_act || ' | ' || case when v_act = '허용' then 'PASS' else 'FAIL' end;
  select (author_id = u_emp and author_name is not null and body = '시험 메시지 1') into v_txt from public.chat_messages where id = v_id;
  res := res || E'\n' || 'T02a | 서버 | 쓴 사람·이름·앞뒤 공백 정리 | 맞음 | ' || coalesce(v_txt, '없음') || ' | ' || case when v_txt = 'true' then 'PASS' else 'FAIL' end;

  -- T03 참여인원(대화 참여) 자동 추가 + 소식 줄이 글보다 앞 ----------------
  select role into v_txt from public.project_members where project_id = v_p and user_id = u_emp;
  res := res || E'\n' || 'T03 | 서버 | 참여인원 자동 추가 | chat | ' || coalesce(v_txt, '없음') || ' | ' || case when v_txt = 'chat' then 'PASS' else 'FAIL' end;
  select count(*) into v_cnt from public.chat_messages c
   where c.project_id = v_p and c.kind = 'system' and c.sys_type = 'member_chat'
     and c.created_at < (select created_at from public.chat_messages where id = v_id);
  res := res || E'\n' || 'T03a | 서버 | 「대화에 참여」 소식 줄(글보다 앞) | 1 | ' || v_cnt || ' | ' || case when v_cnt = 1 then 'PASS' else 'FAIL' end;

  -- T04 쓴 사람 위조 · 시스템 종류 직접 쓰기 ------------------------------
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    insert into public.chat_messages (project_id, kind, body, author_id) values (v_p, 'text', '위조', u_pm);
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T04 | 직원 | 쓴 사람 칸 지정(위조) | 거부(42501) | ' || v_act || ' | ' || case when v_act = '거부(42501)' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    insert into public.chat_messages (project_id, kind, body) values (v_p, 'system', '가짜 소식');
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T04a | 직원 | 시스템 소식 직접 쓰기 | 거부(42501) | ' || v_act || ' | ' || case when v_act = '거부(42501)' then 'PASS' else 'FAIL' end;

  -- T05 협력업체 · 비활성 · 비로그인 -------------------------------------
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_con, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select count(*) into v_cnt from public.chat_messages;
    execute 'reset role';
    v_act := v_cnt || '행';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T05 | 협력업체 | 메시지 읽기 | 0행 | ' || v_act || ' | ' || case when v_act = '0행' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_con, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    insert into public.chat_messages (project_id, kind, body) values (v_p, 'text', '협력업체 글');
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T05a | 협력업체 | 글쓰기 | 거부(42501) | ' || v_act || ' | ' || case when v_act = '거부(42501)' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_ina, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select count(*) into v_cnt from public.chat_messages;
    execute 'reset role';
    v_act := v_cnt || '행';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T05b | 비활성 | 메시지 읽기 | 0행 | ' || v_act || ' | ' || case when v_act = '0행' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_ina, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    insert into public.chat_messages (project_id, kind, body) values (v_p, 'text', '비활성 글');
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T05c | 비활성 | 글쓰기 | 거부(42501) | ' || v_act || ' | ' || case when v_act = '거부(42501)' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', '', true);
    execute 'set local role anon';
    select count(*) into v_cnt from public.chat_messages;
    execute 'reset role';
    v_act := v_cnt || '행';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T05d | 비로그인 | 메시지 읽기 | 거부(42501) | ' || v_act || ' | ' || case when v_act = '거부(42501)' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', '', true);
    execute 'set local role anon';
    perform public.chat_room_list();
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T05e | 비로그인 | 방 목록 함수 | 거부(42501) | ' || v_act || ' | ' || case when v_act = '거부(42501)' then 'PASS' else 'FAIL' end;

  -- T06 안 읽은 수 · 멘션 · 읽음 · 방 나가기 --------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', a_pm, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_j := public.chat_unread_counts();
  execute 'reset role';
  res := res || E'\n' || 'T06 | PM | 안 읽은 수(직원 글 1) | total 1 | total ' || coalesce(v_j->>'total', '?') || ' | ' || case when (v_j->>'total') = '1' then 'PASS' else 'FAIL' end;
  perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.chat_messages (project_id, kind, body, mentions) values (v_p, 'text', '@다른직원 확인 부탁', array[u_oth, u_emp]) returning id into v_id2;
  execute 'reset role';
  select (mentions = array[u_oth]) into v_txt from public.chat_messages where id = v_id2;
  res := res || E'\n' || 'T06a | 서버 | 멘션 정리(본인 제외) | true | ' || coalesce(v_txt, '없음') || ' | ' || case when v_txt = 'true' then 'PASS' else 'FAIL' end;
  perform set_config('request.jwt.claims', json_build_object('sub', a_oth, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_j := public.chat_unread_counts();
  execute 'reset role';
  res := res || E'\n' || 'T06b | 비참여 직원 | 멘션 받음 | total 1 · mentions 1 | total ' || coalesce(v_j->>'total', '?') || ' · mentions ' || coalesce(v_j->>'mentions', '?')
         || ' | ' || case when (v_j->>'total') = '1' and (v_j->>'mentions') = '1' then 'PASS' else 'FAIL' end;
  perform set_config('request.jwt.claims', json_build_object('sub', a_pm, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_j := public.chat_unread_counts();
  v_t := public.chat_mark_read(v_p);
  v_cnt := (public.chat_unread_counts()->>'total')::int;
  execute 'reset role';
  res := res || E'\n' || 'T06c | PM | 읽기 전 2 → 읽음 표시 뒤 0 | 2 → 0 | ' || coalesce(v_j->>'total', '?') || ' → ' || v_cnt || ' | ' || case when (v_j->>'total') = '2' and v_cnt = 0 then 'PASS' else 'FAIL' end;
  perform set_config('request.jwt.claims', json_build_object('sub', a_pm, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.chat_set_mute(v_p, true);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.chat_messages (project_id, kind, body) values (v_p, 'text', '나간 뒤 글') returning id into v_id3;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a_pm, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_cnt := (public.chat_unread_counts()->>'total')::int;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.chat_messages (project_id, kind, body, mentions) values (v_p, 'text', '@PM 확인', array[u_pm]);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a_pm, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_cnt2 := (public.chat_unread_counts()->>'total')::int;
  execute 'reset role';
  res := res || E'\n' || 'T06d | PM(방 나감) | 일반 글 0 · 멘션 글 1 | 0 · 1 | ' || v_cnt || ' · ' || v_cnt2 || ' | ' || case when v_cnt = 0 and v_cnt2 = 1 then 'PASS' else 'FAIL' end;

  -- T07 방 목록 ----------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select (x.is_member and x.my_role = 'chat' and x.last_body = '@PM 확인') into v_txt from public.chat_room_list() x where x.project_id = v_p;
  select count(*) into v_cnt from public.chat_room_list();
  execute 'reset role';
  select count(*) into v_cnt2 from public.projects;
  res := res || E'\n' || 'T07 | 직원 | 방 목록(모든 용역 · 내 역할 chat · 마지막 글) | true · ' || v_cnt2 || '개 | ' || coalesce(v_txt, '없음') || ' · ' || v_cnt || '개 | '
         || case when v_txt = 'true' and v_cnt = v_cnt2 then 'PASS' else 'FAIL' end;

  -- T08 수정 · 삭제 --------------------------------------------------------
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.chat_edit(v_id, '시험 메시지 1 (고침)');
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  select count(*) into v_cnt from public.chat_message_logs where message_id = v_id and action = 'edit';
  res := res || E'\n' || 'T08 | 직원 | 본인 글 수정(+기록) | 허용 · 1 | ' || v_act || ' · ' || v_cnt || ' | ' || case when v_act = '허용' and v_cnt = 1 then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_pm, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.chat_edit(v_id, '남의 글 고치기');
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T08a | PM | 남의 글 수정 | 거부(42501) | ' || v_act || ' | ' || case when v_act = '거부(42501)' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_pm, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.chat_delete(v_id);
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T08b | PM(관리자 아님) | 남의 글 삭제 | 거부(42501) | ' || v_act || ' | ' || case when v_act = '거부(42501)' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_adm, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.chat_delete(v_id);
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  select (deleted and body = '' and attachments = '[]'::jsonb) into v_txt from public.chat_messages where id = v_id;
  res := res || E'\n' || 'T08c | 관리자 | 남의 글 삭제(「삭제된 메시지」로 남김) | 허용 · true | ' || v_act || ' · ' || coalesce(v_txt, '없음') || ' | '
         || case when v_act = '허용' and v_txt = 'true' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.chat_delete(v_id3);
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T08d | 직원 | 본인 글 삭제 | 허용 | ' || v_act || ' | ' || case when v_act = '허용' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select count(*) into v_cnt from public.chat_message_logs;
    execute 'reset role';
    v_act := v_cnt || '행';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T08e | 직원 | 수정·삭제 기록 보기 | 0행 | ' || v_act || ' | ' || case when v_act = '0행' then 'PASS' else 'FAIL' end;

  -- T09 첨부 · 답장 검사 ---------------------------------------------------
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    insert into public.chat_messages (project_id, kind, body, attachments)
    values (v_p, 'file', '', jsonb_build_array(jsonb_build_object('name', '도면.dwg', 'orig', '도면.dwg', 'kind', 'file', 'size', 12345,
             'path', bs || bs || 'nas' || bs || '용역' || bs || '2026' || bs || '26-101_시험' || bs || '주고받은 파일' || bs || '20261212' || bs || '도면.dwg')));
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate, e_msg = message_text; v_act := '거부(' || e_state || ' ' || left(e_msg, 40) || ')'; end;
  res := res || E'\n' || 'T09 | 직원 | 파일 메시지(NAS 경로) | 허용 | ' || v_act || ' | ' || case when v_act = '허용' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    insert into public.chat_messages (project_id, kind, body, attachments)
    values (v_p, 'file', '', jsonb_build_array(jsonb_build_object('name', 'x.txt', 'path', 'relative/x.txt')));
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T09a | 직원 | 이상한 경로 첨부 | 거부(22023) | ' || v_act || ' | ' || case when v_act = '거부(22023)' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    insert into public.chat_messages (project_id, kind, body, reply_to) values (v_p2, 'text', '다른 방 답장', v_id2);
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T09b | 직원 | 다른 방 메시지에 답장 | 거부(22023) | ' || v_act || ' | ' || case when v_act = '거부(22023)' then 'PASS' else 'FAIL' end;

  -- T10 시스템 소식 --------------------------------------------------------
  update public.projects set end_date = (now() at time zone 'Asia/Seoul')::date + 7 where id = v_p;   -- 「기간 변경」 소식 + 기한 임박 대상
  select count(*) into v_cnt from public.chat_messages where project_id = v_p and sys_type = 'dates';
  res := res || E'\n' || 'T10 | 서버 | 준공일 변경 소식 | 1 이상 | ' || v_cnt || ' | ' || case when v_cnt >= 1 then 'PASS' else 'FAIL' end;
  perform public.chat_due_tick();
  perform public.chat_due_tick();
  select count(*) into v_cnt from public.chat_messages where project_id = v_p and sys_type = 'due';
  res := res || E'\n' || 'T10a | 예약 | 기한 D-7 소식(두 번 돌려도 한 줄) | 1 | ' || v_cnt || ' | ' || case when v_cnt = 1 then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_pm, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    update public.projects set status = '중지' where id = v_p;
    insert into public.project_events (project_id, type, title, event_date, done) values (v_p, '보고회', '시험 보고회', (now() at time zone 'Asia/Seoul')::date + 30, false);
    insert into public.weekly_reports (project_id, week_date, progress_pct) values (v_p, date_trunc('week', now() + interval '60 years')::date, 37);
    insert into public.change_logs (project_id, field_name, old_value, new_value, changed_by) values (v_p, '계약서 등록', '', '시험번호 | 1,234,000원', u_pm);
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate, e_msg = message_text; v_act := '거부(' || e_state || ' ' || left(e_msg, 60) || ')'; end;
  select string_agg(sys_type, ',' order by sys_type) into v_txt from public.chat_messages
   where project_id = v_p and kind = 'system' and sys_type in ('status', 'event_add', 'weekly', 'contract');
  res := res || E'\n' || 'T10b | PM | 상태·주요공정·주간보고·계약 소식 | contract,event_add,status,weekly | ' || v_act || ' · ' || coalesce(v_txt, '없음') || ' | '
         || case when v_act = '허용' and v_txt = 'contract,event_add,status,weekly' then 'PASS' else 'FAIL' end;
  select count(*) into v_cnt from public.chat_messages where project_id = v_p and sys_type = 'contract' and (body like '%1,234,000%' or body like '%시험번호%');
  res := res || E'\n' || 'T10c | 서버 | 계약 소식에 금액 없음 | 0 | ' || v_cnt || ' | ' || case when v_cnt = 0 then 'PASS' else 'FAIL' end;
  perform set_config('request.jwt.claims', json_build_object('sub', a_pm, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_cnt := (public.chat_unread_counts()->>'total')::int;
  perform public.chat_set_mute(v_p, false);
  v_cnt2 := (public.chat_unread_counts()->>'total')::int;
  execute 'reset role';
  res := res || E'\n' || 'T10d | PM | 시스템 소식은 안 셈(나감 중 멘션 1 → 나감 해제 뒤 멘션 1 + 파일 1, 지운 글 제외) | 1 → 2 | ' || v_cnt || ' → ' || v_cnt2 || ' | '
         || case when v_cnt = 1 and v_cnt2 = 2 then 'PASS' else 'FAIL' end;

  -- T11 용역 접근 권한 · 협력업체에게 대화 참여 숨김 ---------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_cnt from public.my_project_ids() as t(x) where x = v_p;
  execute 'reset role';
  res := res || E'\n' || 'T11 | 직원(대화 참여만) | my_project_ids 에 그 용역 | 0 | ' || v_cnt || ' | ' || case when v_cnt = 0 then 'PASS' else 'FAIL' end;
  insert into public.project_members (project_id, user_id, role) values (v_p, u_con, 'contractor') on conflict (project_id, user_id) do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', a_con, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_cnt from public.project_members where project_id = v_p and role = 'chat';
  select count(*) into v_cnt2 from public.project_members where project_id = v_p;
  execute 'reset role';
  res := res || E'\n' || 'T11a | 협력업체(그 용역 배정) | 참여인원 중 대화 참여 행 | 0 (전체 ' || v_cnt2 || ') | ' || v_cnt || ' | ' || case when v_cnt = 0 and v_cnt2 > 0 then 'PASS' else 'FAIL' end;

  -- T12 알림 트리거(공개 전 꺼짐 / 켜면 요청 1건 — 되돌리므로 실제로 나가지 않음) -------
  select exists (select 1 from public.push_subscriptions) into v_subs;
  select count(*) into v_q0 from net.http_request_queue;
  perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.chat_messages (project_id, kind, body) values (v_p, 'text', '알림 꺼짐 시험');
  execute 'reset role';
  select count(*) into v_q1 from net.http_request_queue;
  update public.app_settings set chat = chat || '{"push": true}'::jsonb where id = 1;
  perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.chat_messages (project_id, kind, body) values (v_p, 'text', '알림 켜짐 시험');
  execute 'reset role';
  select count(*) into v_q2 from net.http_request_queue;
  res := res || E'\n' || 'T12 | 서버 | 알림 요청(꺼짐 0 · 켜짐 ' || case when v_subs then 1 else 0 end || ') | 0 · ' || case when v_subs then 1 else 0 end || ' | '
         || (v_q1 - v_q0) || ' · ' || (v_q2 - v_q1) || ' | ' || case when v_q1 = v_q0 and (v_q2 - v_q1) = case when v_subs then 1 else 0 end then 'PASS' else 'FAIL' end;
  select jsonb_array_length(public.chat_push_targets((select id from public.chat_messages where project_id = v_p and body = '알림 켜짐 시험' limit 1))->'targets') into v_cnt;
  res := res || E'\n' || 'T12a | 서버 | 알림 대상 함수 동작(기기 수) | 0 이상 | ' || coalesce(v_cnt::text, '오류') || ' | ' || case when v_cnt is not null then 'PASS' else 'FAIL' end;

  -- T14 남의 이름·상태를 묻는 내부 함수는 화면 권한으로 못 부름 ---------------------
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_con, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.chat_uname(u_emp);
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T14 | 협력업체 | 이름 묻기 함수(chat_uname) | 거부(42501) | ' || v_act || ' | ' || case when v_act = '거부(42501)' then 'PASS' else 'FAIL' end;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', a_emp, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.chat_user_ok(u_oth);
    execute 'reset role';
    v_act := '허용';
  exception when others then get stacked diagnostics e_state = returned_sqlstate; v_act := '거부(' || e_state || ')'; end;
  res := res || E'\n' || 'T14a | 직원 | 상태 묻기 함수(chat_user_ok) | 거부(42501) | ' || v_act || ' | ' || case when v_act = '거부(42501)' then 'PASS' else 'FAIL' end;
  perform set_config('request.jwt.claims', json_build_object('sub', a_con, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_txt := coalesce(array_length(public.chat_mentions_clean(array[u_emp, u_oth]), 1), 0)::text;
  execute 'reset role';
  res := res || E'\n' || 'T14b | 협력업체 | 멘션 정리 함수로 직원 확인 | 0명 | ' || v_txt || '명 | ' || case when v_txt = '0' then 'PASS' else 'FAIL' end;

  -- T13 Realtime 발행 -----------------------------------------------------
  select count(*) into v_cnt from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages';
  res := res || E'\n' || 'T13 | 서버 | Realtime 에 chat_messages | 1 | ' || v_cnt || ' | ' || case when v_cnt = 1 then 'PASS' else 'FAIL' end;

  n_pass := (length(res) - length(replace(res, '| PASS', ''))) / length('| PASS');
  n_fail := (length(res) - length(replace(res, '| FAIL', ''))) / length('| FAIL');
  raise exception 'TEST PASS=% FAIL=% %', n_pass, n_fail, res;
end $b$;
