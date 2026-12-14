-- 입찰관리 tune1 — 되돌리기. 01 스냅샷(backup.bid_tune1_20261214)의 함수 정의·설정 값으로.
-- 영향: bid_judge_part · bid_judge_notice · bid_rank_notice · bid_list 를 적용 전 정의로, other_field_keywords 를 적용 전 값으로,
--       bid_judge_parts · bid_region_hint · bid_region_guess 삭제(화면은 bid_judge_parts 가 없으면 예전처럼 8조각). 표 bid_region_dict 는 남김(데이터).
--       되돌린 뒤 화면 설정 저장(= 다시 판정)을 한 번 하면 판정·점수가 예전 규칙으로 다시 채워진다(8조각은 시간 초과가 날 수 있음).
begin;
do $r$
declare x record;
begin
  for x in select def from backup.bid_tune1_20261214 where kind = 'fn' loop execute x.def; end loop;
end $r$;
update public.bid_settings
   set other_field_keywords = (select array(select jsonb_array_elements_text(val)) from backup.bid_tune1_20261214 where kind = 'setting' and name = 'other_field_keywords')
 where id = 1;
drop function if exists public.bid_judge_parts(integer);
drop function if exists public.bid_region_hint(text, text, text);
drop function if exists public.bid_region_guess(text);
commit;
