-- 입찰관리 tune2 — 되돌리기
-- 영향 범위: 함수 3개를 01 스냅샷 정의로 되돌림. 새 칸(bid_settings 3개 · bid_notice_rank 2개)은 남겨 둠(값만 있고 쓰는 곳이 없어짐).
-- 되돌린 뒤 다시 판정(설정 탭 저장 또는 bid_judge_part 조각)을 돌리면 「안내 공고」 판정·「마감 추정」 배지가 사라진다.
begin;
do $r$
declare r record;
begin
  for r in select distinct on (name) name, def from backup.bid_tune2_20261215 where kind = 'function' order by name, saved_at loop
    execute r.def;
  end loop;
end $r$;
revoke update (notice_only_keywords, no_close_days, closed_status_patterns) on public.bid_settings from authenticated;
commit;
