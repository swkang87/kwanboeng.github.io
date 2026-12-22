-- site-visits — 되돌리기. 영향 범위: 캐시 표 하나만(업무 데이터 아님, 다시 받으면 채워짐).
--   먼저 config.js SYSTEM.VISITS.ENABLED = false 로 화면을 끄고, 함수 site-visits 는 대시보드에서 지운다.
--   표 삭제는 CLAUDE.md 멈춤 조건이라 승우 확인 뒤에만 실행한다.
begin;
drop table if exists public.site_visits_cache;
commit;
