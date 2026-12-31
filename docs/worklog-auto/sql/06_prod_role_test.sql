-- 운영 DB 역할 시험(읽기만, 끝에서 예외로 전부 되돌림). 이름·내용은 보지 않고 역할별 사람 수와 종류별 건수만 돌려준다.
do $t$
declare r record; v jsonb; a jsonb; o text := ''; t0 timestamptz; v_adm text := (select admin_team_name from app_settings where id = 1);
  v_teams text[] := (select array_agg(name) from teams where name is distinct from (select admin_team_name from app_settings where id = 1));
begin
  for r in select distinct on (u.role, t.name = v_adm) u.id, u.auth_id, u.role, (t.name = v_adm) adm from users u left join teams t on t.id = u.team_id
           where u.auth_id is not null and (u.leave_date is null or u.leave_date >= current_date) order by u.role, t.name = v_adm loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.auth_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      t0 := clock_timestamp();
      v := worklog_days('2026-12-01', '2026-12-31', null, v_teams, array['보고회', '위원회']);
      a := worklog_days('2026-12-01', '2026-12-31', null, array[v_adm], array['보고회', '위원회']);
      o := o || format(E'\n%s/관리팀=%s 팀 %s명 %s | 관리팀 %s명 %s | %sms', r.role, r.adm, jsonb_array_length(v -> 'people'),
        (select jsonb_object_agg(s, n) from (select i ->> 'src' s, count(*) n from jsonb_array_elements(v -> 'items') i group by 1) q), jsonb_array_length(a -> 'people'),
        (select jsonb_object_agg(s, n) from (select i ->> 'src' s, count(*) n from jsonb_array_elements(a -> 'items') i group by 1) q), round(extract(epoch from clock_timestamp() - t0) * 1000));
    exception when others then o := o || format(E'\n%s 막힘 %s', r.role, sqlstate); end;
    reset role;
  end loop;
  raise exception 'RESULT %', o;
end $t$;
