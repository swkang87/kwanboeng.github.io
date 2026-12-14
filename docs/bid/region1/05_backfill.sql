-- 05_backfill.sql — 적용 뒤 지금 공고(is_latest)의 지역 구분·추천 점수를 한 번 채움(bid_notice_rank 에 넣기만 — 다른 행 변경은 「○○ 추정」 배지뿐)
-- 앞으로는 판정 때(bid_judge_notice) 자동으로 채워진다. 설정 탭 저장 = 다시 판정(bid_judge_part) = 다시 채움.
do $b$ declare r record; c int := 0; begin
  for r in select id from public.bid_notices where is_latest order by id loop perform public.bid_rank_notice(r.id); c := c + 1; end loop;
  raise notice 'ranked %', c;
end $b$;
