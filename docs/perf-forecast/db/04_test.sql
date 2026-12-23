-- 2026-12-23 결과: 관리자·관리팀 수정 1행·기록 +1 / 그 밖 직원·협력업체 0행 / 음수 거부
-- 역할 시험(마지막 예외로 전부 되돌림). 결과는 오류 문구로 나온다.
do $$
declare r record; pid uuid; n int; lg0 int; lg1 int; i int := 0; res text := '';
begin
  select project_id into pid from public.contracts where project_id is not null limit 1;
  for r in select distinct on (k) k, auth_id from (
      select case when u.role='admin' then '1 관리자' when u.role='contractor' then '4 협력업체'
        when t.name = (select admin_team_name from public.app_settings limit 1) then '2 관리팀' else '3 그 밖 직원' end k, u.auth_id
      from public.users u left join public.teams t on t.id=u.team_id where u.auth_id is not null and (u.leave_date is null or u.leave_date > current_date)) q order by k, auth_id loop
    i := i + 1;   -- 같은 값이면 변경 기록이 안 남으므로 역할마다 다른 값
    select count(*) into lg0 from public.change_logs;
    perform set_config('request.jwt.claims', json_build_object('sub', r.auth_id, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    update public.contracts set expected_outsource = 20, prior_outsource = 7 + i where project_id = pid; get diagnostics n = row_count;
    execute 'reset role';
    select count(*) into lg1 from public.change_logs;
    res := res || r.k || ': 수정 ' || n || '행 · 변경 기록 +' || (lg1-lg0) || E'\n';
  end loop;
  begin update public.contracts set prior_outsource = -1 where project_id = pid; res := res || '음수 허용됨 FAIL'; exception when check_violation then res := res || '음수 거부 PASS'; end;
  raise exception 'TEST(전부 되돌림)%', E'\n' || res;
end $$;
