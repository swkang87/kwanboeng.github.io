-- site-visits — 스냅샷(보기만, 바꾸는 것 없음). 2026-12-22 적용 전 결과: exists = null(표 없음) · system_key = true
select to_regclass('public.site_visits_cache') as exists, 'system' = any (public.perm_keys()) as system_key;
