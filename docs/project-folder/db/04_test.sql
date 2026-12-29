-- 역할 시험 — 마지막에 예외를 던져 전부 되돌린다(결과 = 예외 글). 읽는 사용자 칸은 auth_id·role 뿐. 시험 용역은 이 안에서 만들고 사라진다.
do $t$
declare
  v_staff uuid; v_contr uuid; v_pid uuid; v_out text := ''; v_pass int := 0; v_fail int := 0; r record; n int; m int; v text;
begin
  select u.auth_id into v_staff from users u where u.role = 'employee' and u.auth_id is not null and u.leave_date is null and not coalesce(u.must_change_pw, false) and not coalesce(u.must_change_id, false) limit 1;
  select u.auth_id into v_contr from users u where u.role = 'contractor' and u.auth_id is not null limit 1;

  -- 이름 규칙(서버 함수)
  for r in select * from (values
    ('보통',            '27-201', '가나군', '다라 도로 기본조사',            '27-201_가나군_다라 도로 기본조사'),
    ('약칭 없음',       '27-201', null,     '다라 도로',                     '27-201_다라 도로'),
    ('약칭 공백만',     '27-201', '  ',     '다라 도로',                     '27-201_다라 도로'),
    ('금지 문자',       '27-201', 'A/B',    '시설:측량/조사_1차 "가"<나>',   '27-201_A B_시설 측량 조사 1차 가 나'),
    ('40자 초과',       '27-201', '가',     repeat('나', 45),                '27-201_가_' || repeat('나', 40)),
    ('40자째 공백',     '27-201', '가',     repeat('나', 39) || ' 다라',     '27-201_가_' || repeat('나', 39)),
    ('40자째 점',       '27-201', '가',     repeat('나', 39) || '.다라',     '27-201_가_' || repeat('나', 39)),
    ('줄바꿈·탭',       '27-201', '가',     E'나\n다\t라',                   '27-201_가_나 다 라'),
    ('번호 없음',       null,     '가',     '나',                            null),
    ('번호 빈 글자',    ' ',      '가',     '나',                            null)
  ) t(nm, a, b, c, want) loop
    v := project_folder_name(r.a, r.b, r.c);
    if v is not distinct from r.want then v_pass := v_pass + 1; else v_fail := v_fail + 1; v_out := v_out || ' / FAIL ' || r.nm || ' → ' || coalesce(v, 'NULL'); end if;
  end loop;

  -- 내부 직원: 등록·정리·기록
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into projects (name, category, client, status, client_short) values ('시험 용역', '관급', '시험 발주처', '진행중', '  가나__군/청 ') returning id, client_short into v_pid, v;
  if v = '가나 군 청' then v_pass := v_pass + 1; else v_fail := v_fail + 1; v_out := v_out || ' / FAIL 정리 → ' || coalesce(v, 'NULL'); end if;
  reset role;
  select count(*) into m from chat_messages where project_id = v_pid;
  set local role authenticated;
  update projects set client_short = '가나군' where id = v_pid;
  update projects set client_short = ' 가나군 ' where id = v_pid;          -- 정리하면 같은 값 = 기록 없음
  update projects set client_short = '' where id = v_pid returning client_short into v;
  if v is null then v_pass := v_pass + 1; else v_fail := v_fail + 1; v_out := v_out || ' / FAIL 빈 값'; end if;
  begin update projects set client_short = repeat('가', 21) where id = v_pid; v_fail := v_fail + 1; v_out := v_out || ' / FAIL 21자 저장됨';
  exception when check_violation then v_pass := v_pass + 1; end;
  select folder into v from project_folder_names(jsonb_build_array(jsonb_build_object('k', 'a', 'no', '27-101', 'short', '가', 'name', '나')));
  if v = '27-101_가_나' then v_pass := v_pass + 1; else v_fail := v_fail + 1; v_out := v_out || ' / FAIL 직원 묶음 함수'; end if;
  begin perform project_folder_name('27-101', '가', '나'); v_fail := v_fail + 1; v_out := v_out || ' / FAIL 직원이 서버 함수를 부름';
  exception when insufficient_privilege then v_pass := v_pass + 1; end;
  reset role;
  select count(*) into n from change_logs where project_id = v_pid and field_name = '발주처 약칭';
  if n = 2 then v_pass := v_pass + 1; else v_fail := v_fail + 1; v_out := v_out || ' / FAIL 기록 ' || n || '줄(기대 2)'; end if;
  select count(*) - m into n from chat_messages where project_id = v_pid;
  if n = 0 then v_pass := v_pass + 1; else v_fail := v_fail + 1; v_out := v_out || ' / FAIL 대화방 글 ' || n; end if;

  -- 협력업체·비로그인
  if v_contr is null then v_out := v_out || ' / 협력업체 계정 없음(건너뜀)'; else
    perform set_config('request.jwt.claims', json_build_object('sub', v_contr, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update projects set client_short = '다' where id = v_pid; get diagnostics n = row_count;
    if n = 0 then v_pass := v_pass + 1; else v_fail := v_fail + 1; v_out := v_out || ' / FAIL 협력업체 수정됨'; end if;
    begin perform * from project_folder_names('[]'::jsonb); v_fail := v_fail + 1; v_out := v_out || ' / FAIL 협력업체 함수';
    exception when insufficient_privilege then v_pass := v_pass + 1; end;
    reset role;
  end if;
  set local role anon;
  begin perform * from project_folder_names('[]'::jsonb); v_fail := v_fail + 1; v_out := v_out || ' / FAIL 비로그인 함수';
  exception when insufficient_privilege then v_pass := v_pass + 1; end;
  reset role;
  raise exception 'TEST_RESULT pass=% fail=% %', v_pass, v_fail, v_out;
end $t$;
