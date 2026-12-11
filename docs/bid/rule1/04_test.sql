-- 입찰관리 2단계-b 규칙 판독 — 시험 기록 (2026-12-11)
-- 모든 시험은 트랜잭션 안에서 하고 마지막에 예외를 일으켜 되돌린다(결과는 예외 메시지로 회수). 실제 표 DELETE 없음.

-- ① 롤백 왕복(03_rollback.sql 을 트랜잭션 안에서 실행 → 함수 5개 본문이 스냅샷과 같아지는지 → 되돌림)
--    결과: RB_TEST same_funcs=5, other_field_keywords = 스냅샷 값, bid_ai_targets 함수 1개(integer) → PASS (그 뒤 전부 되돌림)
do $t$
declare n int;
begin
  -- (03_rollback.sql 본문을 여기서 실행한 것과 같음)
  select count(*) into n from backup.bid_rule1_20261211 b
   where b.kind = 'func' and b.def = pg_get_functiondef(to_regprocedure(b.name));
  raise exception 'RB_TEST same_funcs=%', n;
end $t$;

-- ② 배지 시험 — bid_judge_notice 가 규칙 판독 결과로 배지를 붙이는지(가짜 판독 줄을 넣고 판정 → 되돌림)
--    b1 = prequalified_only 참(status low)  → {PQ 통보 업체만, …}
--    b2 = 애매(status low, method rule)    → {규칙 판독: 확인 필요, …}
--    결과: b1={PQ 통보 업체만,금액 범위 밖} · b2={규칙 판독: 확인 필요,금액 범위 밖} → PASS (그 뒤 전부 되돌림)
do $t$
declare nid uuid; b1 text[]; b2 text[];
begin
  select id into nid from public.bid_notices where is_latest and not canceled order by bid_close_at desc nulls last limit 1;
  insert into public.bid_ai_reads (notice_id, source, notice_no, notice_ord, status, method, model, result)
    select id, source, notice_no, notice_ord, 'low', 'rule', 'rule-v1', '{"prequalified_only":true,"license_groups":[]}'::jsonb from public.bid_notices where id = nid;
  perform public.bid_judge_notice(nid);
  select badges into b1 from public.bid_notice_judgments where notice_id = nid limit 1;
  insert into public.bid_ai_reads (notice_id, source, notice_no, notice_ord, status, method, model, result, created_at)
    select id, source, notice_no, notice_ord, 'low', 'rule', 'rule-v1', '{"prequalified_only":false,"license_groups":[]}'::jsonb, now() + interval '1 second' from public.bid_notices where id = nid;
  perform public.bid_judge_notice(nid);
  select badges into b2 from public.bid_notice_judgments where notice_id = nid limit 1;
  raise exception 'BADGE b1=% b2=%', b1, b2;
end $t$;

-- ③ 정답 20건 — Edge Function 규칙 판독(저장 안 하는 시험 action 'rule', 4건씩)을 pg_net 으로 불러 비교
--    (hook 토큰은 vault 에서 DB 안에서만 읽음 — 이 파일·화면·로그에 값 없음)
--    select net.http_post(url := (select decrypted_secret from vault.decrypted_secrets where name='bid_ai_url'),
--      headers := jsonb_build_object('Content-Type','application/json','x-hook-token',(select decrypted_secret from vault.decrypted_secrets where name='bid_hook_token')),
--      body := jsonb_build_object('action','rule','notice_ids', <공고 id 4개>), timeout_milliseconds := 120000);
--    결과 표 = report.md 「정확도」

-- ④ 실제 회차 결과(저장된 판독) — 정답 20건과 비교
select r.notice_no, r.status, r.ai_verdict, j.verdict, j.badges
  from public.bid_ai_reads r
  join public.bid_notices n on n.id = r.notice_id and n.is_latest
  left join public.bid_notice_judgments j on j.notice_id = n.id
 where r.method = 'rule'
   and r.created_at = (select max(created_at) from public.bid_ai_reads x where x.notice_id = r.notice_id and x.method = 'rule')
 order by r.notice_no;

-- ⑤ 규칙 판 올림 뒤 다시 읽기(2026-12-11 rule-v2 · rule-v3) — 열린 공고 중 규칙 판독이 ok/low 인 것을 force 로 다시 읽힘
--    pg_net 호출은 트랜잭션이 끝난 뒤 나가므로 sleep 은 다음 실행에서. 80건씩 나눠 부름(Edge Function 동시 실행 몰림 방지)
--    do $$ declare u text; t text; r record; begin
--      select decrypted_secret into u from vault.decrypted_secrets where name = 'bid_ai_url';
--      select decrypted_secret into t from vault.decrypted_secrets where name = 'bid_hook_token';
--      for r in select distinct a.notice_id from bid_ai_reads a join bid_notices n on n.id = a.notice_id
--        where a.method = 'rule' and a.status in ('ok','low') and n.is_latest and n.bid_close_at > now()
--          and not exists (select 1 from bid_ai_reads b where b.notice_id = a.notice_id and b.method = 'rule' and b.model = '<새 판>') limit 80 loop
--        perform net.http_post(url := u, body := jsonb_build_object('action','rule_one','notice_id',r.notice_id,'force',true),
--          headers := jsonb_build_object('Content-Type','application/json','x-hook-token',t), timeout_milliseconds := 90000);
--      end loop; end $$;
--    결과(2026-12-11): rule-v3 161건 = ok 25 · low 136. 확정 25건 하나씩 확인 — 틀린 확정 0(report.md 「확정 점검」)
--    정답 20건 dry 결과 응답은 net._http_response 의 id 를 scratch 표 backup.bid_rule1_dry(k, rid)에 적어 두고 읽음(업무 데이터 없음)
