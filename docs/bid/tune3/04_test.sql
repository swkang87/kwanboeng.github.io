-- 입찰관리 tune3 — 시험(전부 되돌림). 02_apply 본문(begin/commit 제외)을 앞에 붙여 적용 전·후 모두 돌릴 수 있음.
-- 결과는 예외 메시지 'TEST …' 로 돌아옴(끝에 일부러 예외 → 모든 변경 되돌림).
select set_config('request.jwt.claims', json_build_object('sub',(select auth_id from public.users where role='admin' and auth_id is not null limit 1),'role','authenticated')::text, true);
do $t$
declare
  pn jsonb := '{"tab":"national","verdicts":["가능","협정","확인"],"no_judgment":true,"pq":"exclude","price":"exclude","min":"exclude","sort":"rec","limit":1000}';
  pl jsonb := '{"tab":"local","verdicts":["가능","협정","확인"],"no_judgment":true,"pq":"include","price":"include","min":"include","limit":1000}';
  t0 int; t1 int; t2 int; t3 int; h1 int; c0 int; c1 int; nid uuid; nsrc text; nno text; rid uuid; out text := ''; rs record; lg int; nn public.bid_notices; ord2 text;
  ok int := 0; bad int := 0;
  cols text := (select string_agg(quote_ident(attname), ', ' order by attnum) from pg_attribute where attrelid = 'public.bid_notices'::regclass and attnum > 0 and not attisdropped and attgenerated = '');
begin
  t0 := (public.bid_list(pn)->>'total')::int;
  select (r->>'id')::uuid, r->>'source', r->>'notice_no' into nid, nsrc, nno from jsonb_array_elements(public.bid_list(pn)->'rows') r limit 1;
  select sum((d->>'close')::int + (d->>'open')::int + (d->>'reg')::int) into c0 from jsonb_array_elements(public.bid_calendar(pn - 'sort' - 'limit')->'days') d;
  -- 1) 숨김(사람이 하는 것처럼 authenticated 로)
  set local role authenticated;
  insert into public.bid_reviews (source, notice_no, status) values (nsrc, nno, 'skip') returning id into rid;
  reset role;
  t1 := (public.bid_list(pn)->>'total')::int;
  h1 := (public.bid_list(pn || '{"hidden":"only"}')->>'total')::int;
  select sum((d->>'close')::int + (d->>'open')::int + (d->>'reg')::int) into c1 from jsonb_array_elements(public.bid_calendar(pn - 'sort' - 'limit')->'days') d;
  select count(*) into lg from public.bid_review_logs where review_id = rid and field = 'status' and new_value = 'skip' and by_user is not null;
  out := out || format(E'\n숨김: 전국 %s → %s (기대 -1) %s', t0, t1, case when t1 = t0 - 1 then 'PASS' else 'FAIL' end);
  if t1 = t0 - 1 then ok := ok + 1; else bad := bad + 1; end if;
  out := out || format(E'\n숨긴 공고만 보기 %s (기대 1) %s', h1, case when h1 = 1 then 'PASS' else 'FAIL' end);
  if h1 = 1 then ok := ok + 1; else bad := bad + 1; end if;
  out := out || format(E'\n달력 합 %s → %s (줄어듦 또는 같음 — 날짜 범위 밖이면 같음) %s', c0, c1, case when c1 <= c0 then 'PASS' else 'FAIL' end);
  if c1 <= c0 then ok := ok + 1; else bad := bad + 1; end if;
  out := out || format(E'\n기록(누가) %s %s', lg, case when lg = 1 then 'PASS' else 'FAIL' end);
  if lg = 1 then ok := ok + 1; else bad := bad + 1; end if;
  -- status 'skip' 고르면 숨긴 공고 포함
  t2 := (public.bid_list(pn || '{"status":"skip"}')->>'total')::int;
  out := out || format(E'\n검토: 불참 고르기 %s (기대 1) %s', t2, case when t2 = 1 then 'PASS' else 'FAIL' end);
  if t2 = 1 then ok := ok + 1; else bad := bad + 1; end if;
  -- 2) 되살리기
  set local role authenticated;
  update public.bid_reviews set status = 'new' where id = rid;
  reset role;
  t2 := (public.bid_list(pn)->>'total')::int;
  out := out || format(E'\n되살리기 %s (기대 %s) %s', t2, t0, case when t2 = t0 then 'PASS' else 'FAIL' end);
  if t2 = t0 then ok := ok + 1; else bad := bad + 1; end if;
  -- 3) 정정 차수 — 금액 같음 → 숨김 유지 / 금액 바뀜 → 다시 보임 + amended_at
  update public.bid_reviews set status = 'skip' where id = rid;
  select * into nn from public.bid_notices where id = nid;
  ord2 := lpad((nn.notice_ord::int + 1)::text, length(nn.notice_ord), '0');
  execute format('insert into public.bid_notices (%1$s) select %1$s from jsonb_populate_record(null::public.bid_notices, $1)', cols) using to_jsonb(nn) || jsonb_build_object('id', gen_random_uuid(), 'notice_ord', ord2);
  select status, amended_at into rs from public.bid_reviews where id = rid;
  out := out || format(E'\n정정(같은 값) → %s (기대 skip) %s', rs.status, case when rs.status = 'skip' and rs.amended_at is null then 'PASS' else 'FAIL' end);
  if rs.status = 'skip' and rs.amended_at is null then ok := ok + 1; else bad := bad + 1; end if;
  ord2 := lpad((nn.notice_ord::int + 2)::text, length(nn.notice_ord), '0');
  execute format('insert into public.bid_notices (%1$s) select %1$s from jsonb_populate_record(null::public.bid_notices, $1)', cols) using to_jsonb(nn) || jsonb_build_object('id', gen_random_uuid(), 'notice_ord', ord2, 'est_price', coalesce(nn.est_price, 0) + 1000000);
  select status, amended_at into rs from public.bid_reviews where id = rid;
  out := out || format(E'\n정정(금액 바뀜) → %s · amended %s %s', rs.status, rs.amended_at is not null, case when rs.status = 'new' and rs.amended_at is not null then 'PASS' else 'FAIL' end);
  if rs.status = 'new' and rs.amended_at is not null then ok := ok + 1; else bad := bad + 1; end if;
  select count(*) into lg from public.bid_review_logs where review_id = rid and field = 'status' and new_value = 'new' and by_name = '자동(정정 공고)';
  out := out || format(E'\n자동 되살리기 기록 %s %s', lg, case when lg = 1 then 'PASS' else 'FAIL' end);
  if lg = 1 then ok := ok + 1; else bad := bad + 1; end if;
  -- 사람이 다시 바꾸면 amended_at 지움
  update public.bid_reviews set status = 'reviewing' where id = rid;
  select amended_at into rs from public.bid_reviews where id = rid;
  out := out || format(E'\n사람이 바꾸면 정정 표시 지움 %s', case when rs.amended_at is null then 'PASS' else 'FAIL' end);
  if rs.amended_at is null then ok := ok + 1; else bad := bad + 1; end if;
  -- 4) 본문 표: 직원(권한 없음)·anon 은 못 봄, 쓰기 권한 없음
  out := out || format(E'\n본문 표 쓰기 권한(authenticated insert) %s', case when has_table_privilege('authenticated', 'public.bid_notice_texts', 'insert') then 'FAIL' else 'PASS' end);
  if has_table_privilege('authenticated', 'public.bid_notice_texts', 'insert') then bad := bad + 1; else ok := ok + 1; end if;
  out := out || format(E'\n부산 탭 %s', (public.bid_list(pl)->>'total'));
  raise exception 'TEST % PASS / % FAIL%', ok, bad, out;
end $t$;
