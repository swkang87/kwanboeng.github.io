-- 입찰관리 2단계-b 되돌리기 (2026-12-11) — 02_apply.sql 을 되돌린다
-- 함수 본문·설정 값은 01_snapshot.sql 이 backup.bid_rule1_20261211 에 남긴 것으로 되돌린다.
-- 업무 데이터 행은 지우지 않는다: 규칙 판독 기록(bid_ai_reads method='rule')과 사전 'doc' 줄은 남기고,
--   판정이 그 기록을 보지 않도록 기록의 상태만 'failed' 로 바꾸지 않는다 — 대신 아래 4) 처럼 칸을 지우지 않고 판정 함수를 예전 본문으로 되돌린 뒤
--   규칙 판독 결과를 판정에서 빼려면 5) 의 갱신을 쓴다(선택).
-- Edge Function 은 docs/bid/rule1/snapshot_bid-ai_v3/ 의 소스로 다시 배포(verify_jwt false).
begin;

-- 1) 함수 본문 되돌리기(bid_ai_targets 는 인자 1개짜리로)
drop function if exists public.bid_ai_targets(integer, text);
do $$
declare r record;
begin
  for r in select name, def from backup.bid_rule1_20261211 where kind = 'func' loop
    execute r.def;
  end loop;
end $$;
revoke all on function public.bid_ai_targets(integer) from public, anon, authenticated;

-- 2) 다른 분야 제외 키워드 되돌리기
update public.bid_settings s
   set other_field_keywords = (select array(select jsonb_array_elements_text(b.val)) from backup.bid_rule1_20261211 b where b.kind = 'setting' and b.name = 'other_field_keywords')
 where s.id = 1;

-- 3) 판독 방식 칸은 남김(행 삭제·칸 삭제 없음). 예전 함수는 이 칸을 보지 않는다.

-- 4) 다시 판정은 커밋 뒤 화면 「설정 저장」 또는 select bid_judge_part(i, 8) (i = 0..7)

-- 5) (선택) 규칙 판독 결과를 판정에서 빼기 — 사람 확인 칸에 'wrong' 을 넣으면 판정 함수가 쓰지 않는다
-- update public.bid_ai_reads set human_check = 'wrong', human_note = '규칙 판독 되돌림' where method = 'rule' and human_check is null;

commit;
