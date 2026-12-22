-- site-visits — 적용. 영향 범위: 새 표 public.site_visits_cache 하나(기존 표·함수·정책 변경 없음)
--   RLS 켜고 정책 없음 + anon·authenticated 권한 회수 → Edge Function site-visits(service_role)만 읽고 쓴다.
begin;
create table public.site_visits_cache (
  property_id   text primary key,
  payload       jsonb,
  fetched_at    timestamptz,
  last_error    text,
  last_error_at timestamptz
);
comment on table public.site_visits_cache is '홈페이지 방문자(GA4) 캐시(Edge Function site-visits 만 읽고 씀, 1시간)';
alter table public.site_visits_cache enable row level security;
revoke all on public.site_visits_cache from public, anon, authenticated;
grant select, insert, update, delete on public.site_visits_cache to service_role;
commit;
