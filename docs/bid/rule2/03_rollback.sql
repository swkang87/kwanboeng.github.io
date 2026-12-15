-- 입찰관리 rule2 — 되돌리기
-- 영향 범위: bid_judge_notice 를 01 스냅샷 정의로 · work_keywords 를 스냅샷 값으로(「성능평가」 다시 넣음).
--   새 표 bid_qual_dict · 칸 held_quals 는 남김(표·칸 삭제 금지 — 판정이 더는 읽지 않음).
--   되돌린 뒤 설정 탭 저장(또는 bid_judge_parts → bid_judge_part)으로 다시 판정할 것.
begin;
do $r$ declare d text; begin
  select def into d from backup.bid_rule2_20261215 where kind = 'function' and name = 'bid_judge_notice' order by saved_at limit 1;
  execute d;
end $r$;
update public.bid_settings set work_keywords = string_to_array((select def from backup.bid_rule2_20261215 where kind = 'setting' and name = 'work_keywords' order by saved_at limit 1), E'\n')
 where id = 1;
commit;
