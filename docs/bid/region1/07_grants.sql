-- 07_grants.sql — 설정 탭 저장용 칸 쓰기 권한(bid_settings 는 칸 단위로 UPDATE 권한을 줌 — RLS 정책은 그대로 has_perm('bid'))
-- 영향: authenticated 에 UPDATE (price_mode · 이번 새 칸 9개). price_mode 는 price1(2026-12-11)에서 칸만 만들고 권한을 빠뜨려
--       설정 탭 저장이 통째로 거부되던 상태였음(이번에 발견).
-- 되돌리기: revoke update (아래 칸들) on public.bid_settings from authenticated;
begin;
grant update (price_mode, national_min_price, strong_high, strong_mid, strong_licenses, distance_tiers, resident_keywords, rec_price_lo, rec_level_high, rec_level_mid, tab_defaults)
  on public.bid_settings to authenticated;
commit;
