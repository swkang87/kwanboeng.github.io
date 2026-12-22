-- site-visits — 시험(한 블록, 끝에 예외로 전부 되돌림). 이름 등 개인정보는 읽지 않고 id·auth_id·role·team_id 만 쓴다.
do $t$
declare
  r record; v boolean; act boolean; nyes int := 0; nno int := 0; nctr int := 0; novr int := 0; v_team uuid; res text := ''; pass int := 0; fail int := 0; ok boolean; n int;
  tname text; cmd text;
begin
  -- T1~T8 직원·비로그인은 표를 직접 읽고 쓸 수 없음
  foreach tname in array array['anon', 'authenticated'] loop
    foreach cmd in array array['select count(*) from public.site_visits_cache', 'insert into public.site_visits_cache(property_id) values (''t'')',
                               'update public.site_visits_cache set last_error = ''x''', 'delete from public.site_visits_cache'] loop
      ok := false;
      begin
        execute format('set local role %I', tname);
        execute cmd;
      exception when insufficient_privilege then ok := true;
      end;
      reset role;
      if ok then pass := pass + 1; else fail := fail + 1; res := res || ' ' || tname || ':' || left(cmd, 6); end if;
    end loop;
  end loop;
  -- T9 service_role 은 읽고 씀
  set local role service_role;
  insert into public.site_visits_cache(property_id, payload) values ('test', '{}') on conflict (property_id) do update set payload = excluded.payload;
  select count(*) into n from public.site_visits_cache where property_id = 'test';
  reset role;
  if n = 1 then pass := pass + 1; else fail := fail + 1; res := res || ' service'; end if;
  -- T10 RLS 켜짐 · 정책 0
  if (select relrowsecurity from pg_class where oid = 'public.site_visits_cache'::regclass)
     and not exists (select 1 from pg_policies where tablename = 'site_visits_cache') then pass := pass + 1; else fail := fail + 1; res := res || ' rls'; end if;
  -- T11~ 계정마다 has_perm('system') — 함수가 쓰는 판정과 같은 호출(로그인 역할 흉내)
  select t.id into v_team from public.teams t join public.app_settings s on s.id = 1 and s.admin_team_name = t.name limit 1;
  for r in select u.auth_id, u.role, coalesce(u.team_id = v_team, false) as adm,
                  exists (select 1 from public.perm_overrides o where o.perm_key = 'system' and o.target_id in (u.id, u.team_id)) as ovr
             from public.users u where u.auth_id is not null loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.auth_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    v := public.has_perm('system'); act := public.is_active_user();
    reset role;
    -- 기대 = 활성 + 협력업체 아님 + (관리자 또는 관리팀). 예외(perm_overrides)가 걸린 계정은 세기만
    if r.ovr then novr := novr + 1;
    elsif v = (act and r.role <> 'contractor' and (r.role = 'admin' or r.adm)) then
      pass := pass + 1;
      if v then nyes := nyes + 1; else nno := nno + 1; end if;
      if r.role = 'contractor' then nctr := nctr + 1; end if;
    else fail := fail + 1; res := res || format(' [%s adm=%s act=%s → %s]', r.role, r.adm, act, v); end if;
  end loop;
  res := res || format(' 허용=%s 거부=%s(협력업체 %s) 예외=%s', nyes, nno, nctr, novr);
  raise exception 'SITEVISITS pass=% fail=% %', pass, fail, res;
end $t$;
