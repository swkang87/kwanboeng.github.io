-- 입찰관리 tune2 — 스냅샷 (2026-12-15)
-- 영향 범위: 없음(백업 표에 함수 정의만 저장). 02_apply 전에 실행.
begin;
create table if not exists backup.bid_tune2_20261215 (kind text, name text, def text, saved_at timestamptz default now());
insert into backup.bid_tune2_20261215 (kind, name, def)
select 'function', p.oid::regprocedure::text, pg_get_functiondef(p.oid)
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('bid_judge_notice', 'bid_rank_notice', 'bid_list');
commit;
select kind, name, length(def) from backup.bid_tune2_20261215 order by 2;
