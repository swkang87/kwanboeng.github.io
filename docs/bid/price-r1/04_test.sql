-- 입찰관리 price-r1 — 시험(트랜잭션 안 · 끝에 예외로 되돌림, 결과는 예외 문구)
-- 1 분야 판정 함수 · 2 권한(직원·비로그인은 표를 못 봄) · 3 계산 함수(투찰 사정률·하한 미달·우리 표시)
do $t$
declare r text := ''; f jsonb; ok int := 0; bad int := 0; uid uuid; n int;
begin
  -- 1 분야
  f := public.bid_res_field_of('○○동 도로 실시설계 용역', null);           if f->>'field' = 'design' then ok:=ok+1; else bad:=bad+1; r:=r||' F1'; end if;
  f := public.bid_res_field_of('○○교 정밀안전점검 용역', null);             if f->>'field' = 'safety' then ok:=ok+1; else bad:=bad+1; r:=r||' F2'; end if;
  f := public.bid_res_field_of('○○ 건설사업관리용역(설계단계)', null);      if f->>'field' = 'cm' and f->'sub' ? 'design' then ok:=ok+1; else bad:=bad+1; r:=r||' F3'; end if;
  f := public.bid_res_field_of('지하시설물 DB구축 용역', null);             if f->>'field' = 'survey' then ok:=ok+1; else bad:=bad+1; r:=r||' F4'; end if;
  f := public.bid_res_field_of('청사 청소 용역', '{1162}');                 if f->>'field' is null then ok:=ok+1; else bad:=bad+1; r:=r||' F5'; end if;
  f := public.bid_res_field_of('○○ 용역', '{3588}');                       if f->>'field' = 'design' and f->>'basis' like '업종%' then ok:=ok+1; else bad:=bad+1; r:=r||' F6'; end if;
  -- 3 계산
  insert into public.bid_res_notices (notice_no, title, lwlt_rate, base_amount, plan_price, status, field)
    values ('TEST-PR1', '시험', 87.745, 100000000, 100500000, 'done', 'design');
  insert into public.bid_res_bids (notice_no, bizno, rank, amount) values
    ('TEST-PR1', '0000000001', 1, 88200000), ('TEST-PR1', '0000000002', 2, 88000000),
    ('TEST-PR1', (select our_biz_nos[1] from public.bid_res_settings where id = 1), 3, 88400000);
  perform public.bid_res_finish('TEST-PR1');
  select count(*) into n from public.bid_res_bids where notice_no = 'TEST-PR1' and below_floor; -- 하한 = 100,500,000 × 87.745% = 88,183,725 → 88,000,000 만 미달
  if n = 1 then ok:=ok+1; else bad:=bad+1; r:=r||' C1('||n||')'; end if;
  if (select round(bid_rate,3) from public.bid_res_bids where notice_no='TEST-PR1' and bizno='0000000001') = round(88200000/(100000000*0.87745)*100,3) then ok:=ok+1; else bad:=bad+1; r:=r||' C2'; end if;
  if (select has_ours and bidders = 3 and actual_rate = 100.5 from public.bid_res_notices where notice_no='TEST-PR1') then ok:=ok+1; else bad:=bad+1; r:=r||' C3'; end if;
  -- 2 권한(직원 = bid 권한 없는 내부 직원 하나 흉내)
  select u.auth_id into uid from public.users u where u.role = 'employee' and u.auth_id is not null
    and not exists (select 1 from public.teams t where t.id = u.team_id and t.name = (select admin_team_name from public.app_settings limit 1)) limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.bid_res_notices;
  if n = 0 then ok:=ok+1; else bad:=bad+1; r:=r||' P1('||n||')'; end if;
  begin insert into public.bid_res_fields (key, name, priority) values ('x','x',9); bad:=bad+1; r:=r||' P2';
  exception when insufficient_privilege then ok:=ok+1; end;
  reset role;
  set local role anon;
  begin perform count(*) from public.bid_res_bids; bad:=bad+1; r:=r||' P3';
  exception when insufficient_privilege then ok:=ok+1; end;
  reset role;
  raise exception 'RESULT ok=% bad=% %', ok, bad, r;
end $t$;
