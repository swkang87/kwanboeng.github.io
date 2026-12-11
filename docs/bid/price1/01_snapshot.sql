-- 01_snapshot.sql — 5억 상한 공고 숨김 적용 전 스냅샷 (2026-12-11)
-- 영향: backup.bid_price1_20261211 에 bid_list · bid_calendar · bid_summary 정의와 bid_settings 가격 값을 저장(업무 데이터 변경 없음)
begin;
create schema if not exists backup;
create table if not exists backup.bid_price1_20261211 (kind text not null, name text not null, def text, val jsonb, saved_at timestamptz default now(), primary key (kind, name));
revoke all on backup.bid_price1_20261211 from public, anon, authenticated;
insert into backup.bid_price1_20261211 (kind, name, def)
select 'fn', p.oid::regprocedure::text, pg_get_functiondef(p.oid)
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('bid_list', 'bid_calendar', 'bid_summary')
on conflict (kind, name) do nothing;
insert into backup.bid_price1_20261211 (kind, name, val)
select 'setting', 'price', jsonb_build_object('price_min', price_min, 'price_max', price_max) from public.bid_settings where id = 1
on conflict (kind, name) do nothing;
commit;
