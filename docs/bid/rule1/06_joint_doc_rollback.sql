-- 05_joint_doc_apply.sql 되돌리기: 보관한 함수 본문으로 bid_judge_notice 를 되돌리고 열린 공고를 다시 판정
begin;
do $$ declare d text; begin
  select def into d from backup.bid_rule1_20261211 where kind = 'fn2' and name = 'bid_judge_notice';
  if d is null then raise exception '보관본 없음'; end if;
  execute d;
end $$;
commit;
-- 다시 판정(열린 공고만): select public.bid_judge_notice(id) from public.bid_notices where is_latest and bid_close_at > now();
