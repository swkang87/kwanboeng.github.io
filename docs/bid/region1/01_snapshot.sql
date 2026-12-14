-- 01_snapshot.sql — 부산/전국 탭 나누기 적용 전 스냅샷 (2026-12-14)
-- 영향: backup.bid_region1_20261214 에 bid_list · bid_calendar · bid_summary · bid_judge_notice 정의를 저장(업무 데이터 변경 없음)
begin;
create schema if not exists backup;
create table if not exists backup.bid_region1_20261214 (kind text not null, name text not null, def text, val jsonb, saved_at timestamptz default now(), primary key (kind, name));
revoke all on backup.bid_region1_20261214 from public, anon, authenticated;
insert into backup.bid_region1_20261214 (kind, name, def)
select 'fn', p.oid::regprocedure::text, pg_get_functiondef(p.oid)
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('bid_list', 'bid_calendar', 'bid_summary', 'bid_judge_notice')
on conflict (kind, name) do nothing;
commit;
