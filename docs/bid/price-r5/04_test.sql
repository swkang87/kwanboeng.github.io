-- 입찰관리 price-r5 — 권한 시험(전부 되돌림: 끝에 예외로 결과를 돌려받음). 대상 계정 auth_id 는 실행 때 넣는다.
-- :bid_auth = bid 권한 있는 계정(관리자 또는 관리팀) · :staff_auth = 설계팀 직원(bid 없음)
do $t$ declare r jsonb := '[]'; n int; ok boolean;
begin
  -- 1) bid 권한자: 보기 · 넣기 · 고치기 됨, 지우기 안 됨
  perform set_config('request.jwt.claims', json_build_object('sub', ':bid_auth', 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.bid_res_firm_groups;
  r := r || jsonb_build_object('t','bid 보기','기대','>0','실제',n,'판정', n > 0);
  insert into public.bid_res_firm_groups (grp, name, source, note) values ('KT', '시험업체', '시험', '시험');
  update public.bid_res_firm_groups set note = '시험2' where grp = 'KT';
  get diagnostics n = row_count;
  r := r || jsonb_build_object('t','bid 넣기·고치기','기대',1,'실제',n,'판정', n = 1);
  begin delete from public.bid_res_firm_groups where grp = 'KT'; ok := false;
  exception when insufficient_privilege then ok := true; end;
  r := r || jsonb_build_object('t','bid 지우기 거부','기대',true,'실제',ok,'판정', ok);
  reset role;
  -- 2) 직원(bid 없음): 0줄 · 넣기 거부
  perform set_config('request.jwt.claims', json_build_object('sub', ':staff_auth', 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.bid_res_firm_groups;
  r := r || jsonb_build_object('t','직원 보기','기대',0,'실제',n,'판정', n = 0);
  begin insert into public.bid_res_firm_groups (grp, name) values ('KX', 'x'); ok := false;
  exception when insufficient_privilege or check_violation then ok := true; end;
  r := r || jsonb_build_object('t','직원 넣기 거부','기대',true,'실제',ok,'판정', ok);
  reset role;
  -- 3) 비로그인
  set local role anon;
  begin select count(*) into n from public.bid_res_firm_groups; ok := false;
  exception when insufficient_privilege then ok := true; end;
  r := r || jsonb_build_object('t','anon 거부','기대',true,'실제',ok,'판정', ok);
  reset role;
  raise exception 'TEST_RESULT %', r;
end $t$;
