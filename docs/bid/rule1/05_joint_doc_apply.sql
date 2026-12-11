-- 입찰관리 2단계-b 후속(2026-12-11, 승우 결정 「공고문이 우선」) — 공동도급 허용·불허는 공고문 판독(ok)을 API 값보다 먼저 쓴다
-- 영향: public.bid_judge_notice 한 함수(본문 두 곳만 바꿈). 표·데이터 변경 없음(판정 표는 다시 판정할 때 바뀜)
--   · 판독(status ok, 사람 「틀림」 아님)의 joint.allowed 가 허용·의무·불허면 그 값을 씀(예전: API 값이 비었을 때만)
--   · 공고문 값이 API 값과 다르면 면허 사유 앞에 「공고문 기준 — 」
-- 스냅샷 = backup.bid_rule1_20261211 (kind 'fn2', name 'bid_judge_notice') · 되돌리기 = 06_joint_doc_rollback.sql
begin;
insert into backup.bid_rule1_20261211 (kind, name, def)
select 'fn2', 'bid_judge_notice', pg_get_functiondef('public.bid_judge_notice'::regproc)
 where not exists (select 1 from backup.bid_rule1_20261211 where kind = 'fn2' and name = 'bid_judge_notice');
do $do$
declare d text; o text;
begin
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
end $do$;
commit;
