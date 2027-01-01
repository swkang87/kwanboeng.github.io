-- 권한·상태 시험. 마지막에 예외를 던져 전부 되돌린다(결과 = 예외 글). 내 PC 시험 = docs/esign/test/00_stub.sql → 02_apply.sql → 이 파일.
--   운영에서는 users 의 id·auth_id·role 만 읽고, 시험 계약은 이 안에서 만들고 사라진다. 메일은 나가지 않는다(되돌리므로 호출도 취소).
do $t$
declare a record; g record; e record; i uuid; i2 uuid; j jsonb; c esign_contracts; n int; pass int := 0; fail int := 0; out text := ''; sh text := repeat('a', 64); sh2 text := repeat('b', 64); p jsonb; k text;
begin
  select id, auth_id into a from users where role = 'admin' and auth_id is not null order by id limit 1;
  select id, auth_id into g from users u where role <> 'admin' and auth_id is not null and leave_date is null and perm_for_user(u.id, 'docs_contract') order by id limit 1;
  select id, auth_id into e from users u where role = 'employee' and auth_id is not null and leave_date is null and not perm_for_user(u.id, 'docs_contract') order by id limit 1;
  p := '{"title":"시험 측량 계약","party_name":"가나측량","party_rep":"홍길동","party_email":"Hong@Example.com","amount":3500000,"outsourcing":true,"need":["biz","bank"],"days":14,"spots":[{"who":"us","page":1,"x":0.6,"y":0.8,"w":0.1},{"who":"them","page":1,"x":0.2,"y":0.8,"w":0.1}]}';

  -- 권한 없는 직원
  perform set_config('request.jwt.claims', json_build_object('sub', e.auth_id, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform esign_save(null, p); fail := fail+1; out := out||' /권한없는 저장'; exception when insufficient_privilege then pass := pass+1; end;
  if esign_seal_path() is null and esign_todo() = 0 then pass := pass+1; else fail := fail+1; out := out||' /권한없는 직인'; end if;

  -- 관리팀
  perform set_config('request.jwt.claims', json_build_object('sub', g.auth_id, 'role', 'authenticated')::text, true);
  begin perform esign_save(null, p || '{"party_email":"a@b"}'); fail := fail+1; out := out||' /틀린 메일'; exception when invalid_parameter_value then pass := pass+1; end;
  begin perform esign_save(null, p || '{"grade":"corp"}'); fail := fail+1; out := out||' /없는 등급'; exception when invalid_parameter_value then pass := pass+1; end;
  i := esign_save(null, p); i2 := esign_save(null, p);
  select count(*) into n from esign_contracts where id in (i, i2) and doc_no ~ '-\d{4}-\d{3,}$' and party_email = 'hong@example.com' and status = 'draft';
  if n = 2 and (select max(seq) - min(seq) from esign_contracts where id in (i, i2)) = 1 then pass := pass+1; else fail := fail+1; out := out||' /번호'; end if;
  insert into storage.objects (bucket_id, name) values ('esign', i||'/src.pdf'), ('esign', i||'/sent.pdf'), ('esign', i||'/p1.jpg'), ('esign', i||'/att/scan.pdf');
  pass := pass+1;
  begin insert into storage.objects (bucket_id, name) values ('esign', gen_random_uuid()||'/x.pdf'); fail := fail+1; out := out||' /없는 계약에 올리기'; exception when insufficient_privilege then pass := pass+1; end;
  begin perform access_hash from esign_contracts; fail := fail+1; out := out||' /암호값 보임'; exception when insufficient_privilege then pass := pass+1; end;
  begin update esign_contracts set title = 'x'; fail := fail+1; out := out||' /직접 고치기'; exception when insufficient_privilege then pass := pass+1; end;
  begin insert into esign_events (contract_id, kind, actor) values (i, 'x', 'us'); fail := fail+1; out := out||' /기록 직접 넣기'; exception when insufficient_privilege then pass := pass+1; end;
  begin perform esign_x_open(i, 1, null, true, null, null); fail := fail+1; out := out||' /직원이 상대 함수'; exception when insufficient_privilege then pass := pass+1; end;
  begin perform esign_log(i, 'x', 'us'); fail := fail+1; out := out||' /직원이 기록 함수'; exception when insufficient_privilege then pass := pass+1; end;
  perform esign_save(i, p || jsonb_build_object('src_path', i||'/src.pdf', 'terms_ok', true));
  if esign_seal_path() is null then pass := pass+1; else fail := fail+1; out := out||' /관리팀에게 직인'; end if;
  begin perform esign_send(i, i||'/sent.pdf', sh, jsonb_build_array(i||'/p1.jpg')); fail := fail+1; out := out||' /관리자 아닌 발송'; exception when insufficient_privilege then pass := pass+1; end;

  -- 관리자
  perform set_config('request.jwt.claims', json_build_object('sub', a.auth_id, 'role', 'authenticated')::text, true);
  if esign_todo() >= 1 then pass := pass+1; else fail := fail+1; out := out||' /관리자 할 일'; end if;
  begin perform esign_send(i, i||'/none.pdf', sh, jsonb_build_array(i||'/p1.jpg')); fail := fail+1; out := out||' /없는 파일 발송'; exception when invalid_parameter_value then pass := pass+1; end;
  begin perform esign_send(i2, i||'/sent.pdf', sh, jsonb_build_array(i||'/p1.jpg')); fail := fail+1; out := out||' /남의 파일·외주 미확인'; exception when invalid_parameter_value then pass := pass+1; end;
  perform esign_send(i, i||'/sent.pdf', sh, jsonb_build_array(i||'/p1.jpg'), '4321');
  select count(*) into n from esign_contracts where id = i and status = 'sent' and link_ver = 1 and deadline = (now() at time zone 'Asia/Seoul')::date + 14;
  if n = 1 then pass := pass+1; else fail := fail+1; out := out||' /발송'; end if;
  begin perform esign_save(i, p); fail := fail+1; out := out||' /보낸 뒤 고치기'; exception when invalid_parameter_value then pass := pass+1; end;

  -- 상대방
  set local role service_role;
  begin perform 1 from esign_contracts; fail := fail+1; out := out||' /서버 키 직접 읽기'; exception when insufficient_privilege then pass := pass+1; end;
  j := esign_x_claim(5);
  if exists (select 1 from jsonb_array_elements(j) m where m ->> 'contract_id' = i::text and m ->> 'kind' = 'invite') then pass := pass+1; else fail := fail+1; out := out||' /초대 메일'; end if;
  if not exists (select 1 from jsonb_array_elements(esign_x_claim(5)) m where m ->> 'contract_id' = i::text) then pass := pass+1; else fail := fail+1; out := out||' /두 번 집힘'; end if;
  if esign_x_open(i, 2, '4321', true, null, null) ->> 'state' = 'old' and esign_x_open(gen_random_uuid(), 1, null, true, null, null) = '{"state":"old"}' then pass := pass+1; else fail := fail+1; out := out||' /옛 링크'; end if;
  j := esign_x_open(i, 1, null, false, null, null);
  if j ->> 'state' = 'access' and not j ? 'pages' and not j ? 'mail' then pass := pass+1; else fail := fail+1; out := out||' /확인번호 전 '||j; end if;
  if esign_x_open(i, 1, '1111', true, null, null) ->> 'state' = 'access_wrong' then pass := pass+1; else fail := fail+1; out := out||' /틀린 확인번호'; end if;
  j := esign_x_open(i, 1, '4321', false, '1.1.1.1', 'ua');
  if j ->> 'state' = 'ok' and not j ? 'pages' and j ->> 'mail' = 'h***@example.com' then pass := pass+1; else fail := fail+1; out := out||' /열기 '||j; end if;
  j := esign_x_open(i, 1, '4321', true, '1.1.1.1', 'ua');
  if jsonb_array_length(j -> 'pages') = 1 and jsonb_array_length(j -> 'spots') = 1 then pass := pass+1; else fail := fail+1; out := out||' /보기'; end if;
  if esign_x_reply(i, 1, '4321', 'h1', null, null, null) ->> 'state' = 'code_old' then pass := pass+1; else fail := fail+1; out := out||' /번호 받기 전'; end if;
  if esign_x_code(i, 1, '4321', 'h1', null, null) ->> 'email' = 'hong@example.com' and esign_x_code(i, 1, '4321', 'h2', null, null) ->> 'state' = 'wait' then pass := pass+1; else fail := fail+1; out := out||' /번호 발송'; end if;
  if esign_x_reply(i, 1, '4321', 'zz', null, null, null) = '{"state":"code_wrong","left":4}' then pass := pass+1; else fail := fail+1; out := out||' /틀린 번호'; end if;
  if esign_x_reply(i, 1, '4321', 'h1', null, null, null) ->> 'state' = 'ok' then pass := pass+1; else fail := fail+1; out := out||' /맞는 번호'; end if;
  j := jsonb_build_object('method','photo','stamp',i||'/s.png','signer','홍길동','title','대표','is_rep',true,'agree',true,'consent','["읽음"]'::jsonb,'files',jsonb_build_array(jsonb_build_object('kind','biz','path',i||'/att/b.jpg','name','b.jpg')));
  if esign_x_reply(i, 1, '4321', 'h1', j, null, null) ->> 'state' = 'bad' then pass := pass+1; else fail := fail+1; out := out||' /통장사본 없이'; end if;
  j := jsonb_set(j, '{files,1}', jsonb_build_object('kind','bank','path',i||'/att/c.jpg','name','c.jpg'));
  if esign_x_reply(i, 1, '4321', 'h1', j || '{"is_rep":false}', null, null) ->> 'state' = 'bad' and esign_x_reply(i, 1, '4321', 'h1', j || '{"agree":false}', null, null) ->> 'state' = 'bad'
     and esign_x_reply(i, 1, '4321', 'h1', j || '{"method":"paper"}', null, null) ->> 'state' = 'bad' then pass := pass+1; else fail := fail+1; out := out||' /위임장·동의·방법'; end if;
  if esign_x_change(i, 1, '4321', '금액을 고쳐 주세요', null, null) ->> 'state' = 'ok' and esign_x_change(i, 1, '4321', 'x', null, null) ->> 'state' = 'again' then pass := pass+1; else fail := fail+1; out := out||' /수정 요청'; end if;
  if esign_x_reply(i, 1, '4321', 'h1', j, '2.2.2.2', 'ua') ->> 'state' = 'ok' and esign_x_reply(i, 1, '4321', 'h1', j, null, null) ->> 'state' = 'replied' then pass := pass+1; else fail := fail+1; out := out||' /회신'; end if;

  -- 회신 확인
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', e.auth_id, 'role', 'authenticated')::text, true);
  select (select count(*) from esign_contracts) + (select count(*) from esign_events) + (select count(*) from storage.objects where bucket_id = 'esign') into n;
  if n = 0 then pass := pass+1; else fail := fail+1; out := out||' /권한없는 보기'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', g.auth_id, 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name) values ('esign', i||'/att/b.jpg'), ('esign', i||'/final.pdf');
  select count(*) into n from storage.objects where name = i||'/att/b.jpg';
  perform esign_view(i, i||'/att/b.jpg');
  if n = 0 and (select count(*) from storage.objects where name like i||'/att/%') = 1 then pass := pass+1; else fail := fail+1; out := out||' /첨부는 기록 뒤에만'; end if;
  begin perform esign_view(i, i||'/att/scan.pdf'); fail := fail+1; out := out||' /목록에 없는 첨부'; exception when invalid_parameter_value then pass := pass+1; end;
  begin perform esign_complete(i, i||'/final.pdf', sh2, '{"name":true,"phone":true,"how":"전화"}'); fail := fail+1; out := out||' /계좌 확인 없이'; exception when invalid_parameter_value then pass := pass+1; end;
  begin perform esign_complete(i, i||'/final.pdf', sh2, '{"name":true,"phone":true,"account":true}'); fail := fail+1; out := out||' /방법 없이'; exception when invalid_parameter_value then pass := pass+1; end;
  -- 다시 요청 → 옛 링크 막힘, 첨부는 지울 목록으로
  perform esign_resend(i, 7, '통장사본이 흐립니다');
  set local role service_role;
  if esign_x_open(i, 1, '4321', true, null, null) ->> 'state' = 'old' and esign_x_open(i, 2, '4321', true, null, null) ->> 'message' = '통장사본이 흐립니다' then pass := pass+1; else fail := fail+1; out := out||' /다시 요청'; end if;
  -- 번호 5번 틀림 → 잠김
  perform esign_x_code(i, 2, '4321', 'h3', null, null);
  for n in 1..5 loop j := esign_x_reply(i, 2, '4321', 'bad', null, null, null); end loop;
  if j ->> 'state' = 'locked' and esign_x_reply(i, 2, '4321', 'h3', null, null, null) ->> 'state' = 'locked' then pass := pass+1; else fail := fail+1; out := out||' /잠김'; end if;
  set local role authenticated;
  if (select locked from esign_contracts where id = i) then pass := pass+1; else fail := fail+1; out := out||' /잠김 표시'; end if;
  perform esign_resend(i, 7, null);
  perform esign_staff_reply(i, i||'/att/scan.pdf', '[]', '홍길동', '메일로 받음');
  begin perform esign_complete(i, i||'/final.pdf', sh2, '{"name":true,"phone":true,"account":true,"how":"전화"}'); fail := fail+1; out := out||' /종이 대조 없이'; exception when invalid_parameter_value then pass := pass+1; end;
  perform esign_complete(i, i||'/final.pdf', sh2, '{"name":true,"phone":true,"account":true,"paper":true,"how":"전화"}');
  begin insert into storage.objects (bucket_id, name) values ('esign', i||'/late.pdf'); fail := fail+1; out := out||' /완료 뒤 올리기'; exception when insufficient_privilege then pass := pass+1; end;
  begin perform esign_recall(i, 'x'); fail := fail+1; out := out||' /완료 뒤 회수'; exception when invalid_parameter_value then pass := pass+1; end;
  begin perform esign_drop_files(i); fail := fail+1; out := out||' /관리팀 첨부 삭제'; exception when insufficient_privilege then pass := pass+1; end;
  set local role service_role;
  if esign_x_verify(sh2) ->> 'state' = 'final' and esign_x_verify(sh) ->> 'state' = 'sent' and esign_x_verify(repeat('c', 64)) ->> 'state' = 'none' and esign_x_open(i, 4, '4321', true, null, null) ->> 'state' = 'done' then pass := pass+1; else fail := fail+1; out := out||' /원본 확인'; end if;
  if exists (select 1 from jsonb_array_elements(esign_x_purge_due()) x where x ->> 'id' = i::text and x ->> 'all' = 'false' and jsonb_array_length(x -> 'paths') = 3) then pass := pass+1; else fail := fail+1; out := out||' /옛 첨부 정리 '||esign_x_purge_due(); end if;
  reset role;
  update esign_mails set next_try_at = now() - interval '1 second';
  j := esign_x_claim(50); select string_agg(m ->> 'kind', ',' order by m ->> 'kind') into k from jsonb_array_elements(j) m where m ->> 'contract_id' = i::text;
  if k like '%done_them%' and k like '%done_us%' and k not like '%invite%' and k not like '%again%' then pass := pass+1; else fail := fail+1; out := out||' /완료 메일 '||coalesce(k,'-'); end if;
  -- 기록 고치기·지우기 막힘(소유자도)
  begin update esign_events set kind = 'x' where contract_id = i; fail := fail+1; out := out||' /기록 고침'; exception when insufficient_privilege then pass := pass+1; end;
  begin delete from esign_events where contract_id = i; fail := fail+1; out := out||' /기록 지움'; exception when insufficient_privilege then pass := pass+1; end;
  -- 기한 지남 · 90일 뒤 정리
  update esign_contracts set status = 'sent', deadline = current_date - 5, link_ver = 1, party_rep = '홍길동' where id = i2;
  if esign_x_open(i2, 1, null, true, null, null) ->> 'state' = 'expired' then pass := pass+1; else fail := fail+1; out := out||' /기한 지남'; end if;
  perform esign_x_purged(i2);
  if (select party_rep from esign_contracts where id = i2) is not null then pass := pass+1; else fail := fail+1; out := out||' /이른 정리'; end if;
  update esign_contracts set deadline = current_date - 100 where id = i2;
  perform esign_x_purged(i2); select * into c from esign_contracts where id = i2;
  if c.party_rep is null and c.party_email is null and c.files_state = 'gone' and c.status = 'recalled' and esign_x_purge_due() not in (select jsonb_build_array(x) from jsonb_array_elements(esign_x_purge_due()) x where x ->> 'id' = i2::text) then pass := pass+1; else fail := fail+1; out := out||' /정리'; end if;
  perform esign_tick(); pass := pass+1;
  raise exception '결과: 통과 % · 실패 % %', pass, fail, out;
end $t$;
