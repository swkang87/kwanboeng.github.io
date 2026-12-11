-- 07_joint_doc_test.sql — 트랜잭션 안 시험(끝에 예외로 모두 되돌림): 적용 → 82141 다시 판정 → 결과 → 보관본으로 되돌림 → 같은지
do $t$
declare d text; o text; v1 text; r1 text[]; v2 text; same boolean;
begin
  o := pg_get_functiondef('public.bid_judge_notice'::regproc);
  -- 적용(05 와 같은 본문)
  declare d text; begin

  d := pg_get_functiondef('public.bid_judge_notice'::regproc);
  o := d;
  d := replace(d, 'k0 int; ai_reg text[]; ai_rlim text;', 'k0 int; ai_reg text[]; ai_rlim text; joint_doc boolean := false; jd boolean;');
  d := replace(d, $a$  joint := n.joint_allowed;
  if joint is null and use_ai then
    joint := case ai.result->'joint'->>'allowed' when '허용' then true when '의무' then true when '불허' then false end;
  end if;$a$, $b$  joint := n.joint_allowed;
  -- 공고문 우선(2026-12-11 승우 결정): 판독(ok)이 공동도급 허용·의무·불허를 읽었으면 API 값보다 먼저 씀
  if use_ai then
    jd := case ai.result->'joint'->>'allowed' when '허용' then true when '의무' then true when '불허' then false end;
    if jd is not null then joint_doc := n.joint_allowed is not null and jd is distinct from n.joint_allowed; joint := jd; end if;
  end if;$b$);
  d := replace(d, $a$lic := 'no'; reasons := reasons || ('면허 ' || sat || '/' || total || '개만 보유 — 공동도급 불가');$a$,
                  $b$lic := 'no'; reasons := reasons || (case when joint_doc then '공고문 기준 — ' else '' end || '면허 ' || sat || '/' || total || '개만 보유 — 공동도급 불가');$b$);
  d := replace(d, $a$lic := 'joint'; reasons := reasons || ('면허 '$a$, $b$lic := 'joint'; reasons := reasons || (case when joint_doc then '공고문 기준 — 공동도급 허용 · ' else '' end || '면허 '$b$);
  if d = o or position('joint_doc := n.joint_allowed' in d) = 0 or position('공고문 기준 — 공동도급 허용' in d) = 0 then
    raise exception '바꿀 곳을 찾지 못함 — 적용 안 함';
  end if;
  execute d;
end;
  perform public.bid_judge_notice(id) from public.bid_notices where is_latest and notice_no = 'R26BK01882141';
  select j.verdict, j.reasons into v1, r1 from public.bid_notice_judgments j join public.bid_notices n on n.id = j.notice_id where n.is_latest and n.notice_no = 'R26BK01882141' limit 1;
  execute o;
  same := pg_get_functiondef('public.bid_judge_notice'::regproc) = o;
  raise exception 'JOINT_TEST v=% r=% rollback_same=%', v1, r1, same;
end $t$;
