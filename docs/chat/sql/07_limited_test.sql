-- 05 적용 뒤 시험. 전부 되돌림(마지막 예외) — 결과는 예외 메시지. 알림은 안에서 꺼 둠. 계정은 id·역할만 봄.
do $$
declare res text := ''; r record; v_lim uuid; v_oth uuid; v_cnt int; ok text; v_perm boolean;
begin
  update public.app_settings set chat = chat || '{"push":false}'::jsonb where id = 1;
  select p.id into v_lim from public.projects p, public.app_settings s where s.id = 1 and (s.chat -> 'limited') ? p.category limit 1;
  for r in select u.id, u.auth_id, u.role from public.users u where u.auth_id is not null and (u.leave_date is null or u.leave_date >= current_date) loop
    select p.id into v_oth from public.projects p, public.app_settings s
     where s.id = 1 and not ((s.chat -> 'limited') ? coalesce(p.category, '')) and p.pm_id is distinct from r.id
       and not exists (select 1 from public.project_members m where m.project_id = p.id and m.user_id = r.id) limit 1;
    perform set_config('request.jwt.claims', json_build_object('sub', r.auth_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    v_perm := public.has_perm('chat_limited');
    ok := '';
    begin insert into public.chat_messages(project_id, kind, body) values (v_lim, 'text', 't'); ok := ok || 'L1'; exception when others then ok := ok || 'L0(' || sqlstate || ')'; end;
    begin insert into public.chat_messages(project_id, kind, body) values (v_oth, 'text', 't'); ok := ok || ' O1'; exception when others then ok := ok || ' O0(' || sqlstate || ')'; end;
    reset role;
    res := res || r.role || ':' || v_perm || ' ' || ok || ' | ';
  end loop;
  perform set_config('request.jwt.claims', '', true);
  begin insert into public.chat_messages(project_id, kind, body, sys_type) values (v_lim, 'system', 't', 'status'); res := res || 'system ok'; exception when others then res := res || 'system FAIL ' || sqlerrm; end;
  raise exception 'RESULT %, anon_exec=%', res, has_function_privilege('anon', 'public.chat_can_write(uuid)', 'execute');
end $$;
