-- 03_rollback.sql — 02 되돌리기: bid_list · bid_calendar · bid_summary · bid_judge_notice 를 스냅샷 정의로, 새 함수 2개 삭제(함수만).
-- 표 bid_notice_rank 와 bid_settings 새 칸은 남긴다(표·데이터 삭제 금지 규칙 — 함수가 안 쓰면 아무 영향 없음).
-- 「○○ 추정」 배지는 판정 표에서 빼 둔다(다음 판정 때도 다시 붙지 않음).
begin;
do $do$ declare q record; begin
  for q in select def from backup.bid_region1_20261214 where kind = 'fn' loop execute q.def; end loop;
end $do$;
drop function if exists public.bid_rank_notice(uuid);
drop function if exists public.bid_min_shown(numeric, numeric, text, text, numeric);
update public.bid_notice_judgments j set badges = array(select b from unnest(j.badges) b where b not like '% 추정')
 where exists (select 1 from unnest(j.badges) b where b like '% 추정');
commit;
