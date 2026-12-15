-- 입찰관리 tune3 — 되돌리기
-- 영향 범위: 함수 5개를 01 스냅샷 정의로 되돌림, bid_review_reopen 삭제.
--   새 표 bid_notice_texts 와 bid_reviews 새 칸은 남겨 둠(표 삭제 금지 — 값만 있고 쓰는 곳이 없어짐).
begin;
do $r$
declare r record;
begin
  for r in select distinct on (name) name, def from backup.bid_tune3_20261215 where kind = 'function' order by name, saved_at loop
    execute r.def;
  end loop;
end $r$;
drop function if exists public.bid_review_reopen(uuid);
commit;
