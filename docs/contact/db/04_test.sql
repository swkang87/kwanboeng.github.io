-- 홈페이지 문의하기 — 시험(한 블록, 끝에 예외로 전부 되돌림). 가짜 값만 넣는다.
do $t$
declare pass int := 0; fail int := 0; res text := ''; r jsonb; n int; i int; cmd text; rl text; ok boolean; v uuid := gen_random_uuid();
  base jsonb := '{"topic":"시험","message":"시험 문의입니다","name":"시험","phone":"010-0000-0000"}';
begin
  foreach rl in array array['anon', 'authenticated'] loop
    foreach cmd in array array['select 1 from public.contact_inquiries', 'select 1 from public.contact_settings',
      'insert into public.contact_inquiries(client_id) values (gen_random_uuid())', 'update public.contact_inquiries set name = ''x''',
      'delete from public.contact_inquiries', 'select public.contact_submit(''{}'', ''x'')', 'select * from public.contact_mail_claim(1)',
      'select * from public.contact_files_due(1)', 'select public.contact_mail_tick()', 'select public.contact_purge()'] loop
      ok := false;
      begin execute format('set local role %I', rl); execute cmd; exception when insufficient_privilege then ok := true; end;
      reset role;
      if ok then pass := pass + 1; else fail := fail + 1; res := res || ' ' || rl || ':' || cmd; end if;
    end loop;
  end loop;
  update public.contact_inquiries set mail_status = 'sent', ip_hash = null;     -- 남아 있는 것이 시험에 섞이지 않게(되돌려짐)
  update public.contact_inquiries set sent_at = null, created_at = now() - interval '3 days';
  update public.contact_settings set enabled = true, daily_cap = 50;
  set local role service_role;
  r := public.contact_submit(base || jsonb_build_object('client_id', v), 'A');
  if r ->> 'status' = 'ok' then pass := pass + 1; else fail := fail + 1; res := res || ' submit'; end if;
  if public.contact_submit(base || jsonb_build_object('client_id', v), 'A') = r then pass := pass + 1; else fail := fail + 1; res := res || ' dup'; end if;
  for i in 1..2 loop perform public.contact_submit(base || jsonb_build_object('client_id', gen_random_uuid()), 'A'); end loop;
  if public.contact_submit(base || jsonb_build_object('client_id', gen_random_uuid()), 'A') ->> 'status' = 'rate' then pass := pass + 1; else fail := fail + 1; res := res || ' rate'; end if;
  if public.contact_submit(base || jsonb_build_object('client_id', gen_random_uuid()), 'B') ->> 'status' = 'ok' then pass := pass + 1; else fail := fail + 1; res := res || ' otherip'; end if;
  ok := false;
  begin perform public.contact_submit((base - 'phone') || jsonb_build_object('client_id', gen_random_uuid()), 'C'); exception when check_violation then ok := true; end;
  if ok then pass := pass + 1; else fail := fail + 1; res := res || ' reach'; end if;
  -- 4건 있음: 집기 → 두 번째는 0건, 시각이 지나면 다시 집힘
  select count(*) into n from public.contact_mail_claim(10);
  if n = 4 then pass := pass + 1; else fail := fail + 1; res := res || ' claim' || n; end if;
  select count(*) into n from public.contact_mail_claim(10);
  if n = 0 then pass := pass + 1; else fail := fail + 1; res := res || ' reclaim' || n; end if;
  update public.contact_inquiries set next_try_at = now() - interval '1 second' where mail_status = 'sending';
  reset role;
  if public.contact_mail_tick() is not null then pass := pass + 1; else fail := fail + 1; res := res || ' tick'; end if;
  update public.contact_settings set daily_cap = 3;
  select count(*) into n from public.contact_mail_claim(10);
  if n = 3 then pass := pass + 1; else fail := fail + 1; res := res || ' cap' || n; end if;
  update public.contact_inquiries set mail_status = 'sent', sent_at = now() where mail_status = 'sending';
  if public.contact_mail_tick() is null or (select count(*) from public.contact_mail_claim(10)) = 0 then pass := pass + 1; else fail := fail + 1; res := res || ' capsent'; end if;
  update public.contact_settings set daily_cap = 50, enabled = false;
  if (select count(*) from public.contact_mail_claim(10)) = 0 then pass := pass + 1; else fail := fail + 1; res := res || ' disabled'; end if;
  update public.contact_inquiries set created_at = now() - interval '364 days' where client_id = v;
  perform public.contact_purge();
  if exists (select 1 from public.contact_inquiries where client_id = v and ip_hash is null) then pass := pass + 1; else fail := fail + 1; res := res || ' keep'; end if;
  update public.contact_inquiries set created_at = now() - interval '366 days' where client_id = v;
  perform public.contact_purge();
  if not exists (select 1 from public.contact_inquiries where client_id = v) then pass := pass + 1; else fail := fail + 1; res := res || ' purge'; end if;
  -- 첨부: 기다림 → 5분 전에는 안 집힘 → 다시 누르면 목록만 바뀜 → 올라오면 집힘 → 7일 뒤 지울 대상 → 지운 뒤에만 행 삭제
  update public.contact_settings set enabled = true, daily_cap = 50, file_cap_mb = 1;
  update public.contact_inquiries set mail_status = 'sent', sent_at = now() - interval '2 days', files_state = 'none', created_at = now() - interval '2 days';
  v := gen_random_uuid();
  r := public.contact_submit(base || jsonb_build_object('client_id', v, 'files', '[{"name":"a.jpg","path":"x/0.jpg","size":600000}]'::jsonb), 'F');
  if r ->> 'files_state' = 'wait' and (select count(*) from public.contact_mail_claim(5)) = 0 then pass := pass + 1; else fail := fail + 1; res := res || ' filewait'; end if;
  if public.contact_submit(base || jsonb_build_object('client_id', gen_random_uuid(), 'files', '[{"name":"b.jpg","path":"y/0.jpg","size":600000}]'::jsonb), 'F') ->> 'status' = 'files' then pass := pass + 1; else fail := fail + 1; res := res || ' filecap'; end if;
  perform public.contact_submit(base || jsonb_build_object('client_id', v, 'files', '[{"name":"c.jpg","path":"x/0.jpg","size":5}]'::jsonb), 'F');
  if (select files -> 0 ->> 'name' from public.contact_inquiries where client_id = v) = 'c.jpg' then pass := pass + 1; else fail := fail + 1; res := res || ' fileagain'; end if;
  update public.contact_inquiries set files_state = 'held', next_try_at = now() where client_id = v;
  if (select count(*) from public.contact_mail_claim(5)) = 1 then pass := pass + 1; else fail := fail + 1; res := res || ' fileclaim'; end if;
  update public.contact_inquiries set mail_status = 'sent', sent_at = now() - interval '6 days' where client_id = v;
  if (select count(*) from public.contact_files_due()) = 0 then pass := pass + 1; else fail := fail + 1; res := res || ' fileearly'; end if;
  update public.contact_inquiries set sent_at = now() - interval '8 days' where client_id = v;
  if (select count(*) from public.contact_files_due()) = 1 and public.contact_mail_tick() is not null then pass := pass + 1; else fail := fail + 1; res := res || ' filedue'; end if;
  update public.contact_inquiries set created_at = now() - interval '366 days' where client_id = v; perform public.contact_purge();
  ok := exists (select 1 from public.contact_inquiries where client_id = v);
  update public.contact_inquiries set files_state = 'gone' where client_id = v; perform public.contact_purge();
  if ok and not exists (select 1 from public.contact_inquiries where client_id = v) then pass := pass + 1; else fail := fail + 1; res := res || ' filepurge'; end if;
  if (select not public from storage.buckets where id = 'contact-files') then pass := pass + 1; else fail := fail + 1; res := res || ' bucket'; end if;
  raise exception 'CONTACT pass=% fail=% %', pass, fail, res;
end $t$;
