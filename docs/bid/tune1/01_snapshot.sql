-- 입찰관리 tune1 (2026-12-14) — 적용 전 스냅샷: 바꿀 함수 정의 + 설정 값
-- 영향: backup 스키마에 표 하나 추가(읽기만). 업무 데이터 변경 없음.
begin;
create table if not exists backup.bid_tune1_20261214 (kind text, name text, def text, val jsonb, saved_at timestamptz default now());
insert into backup.bid_tune1_20261214 (kind, name, def)
select 'fn', p.oid::regprocedure::text, pg_get_functiondef(p.oid)
  from pg_proc p where p.pronamespace = 'public'::regnamespace
   and p.proname in ('bid_judge_part', 'bid_judge_notice', 'bid_rank_notice', 'bid_list');
insert into backup.bid_tune1_20261214 (kind, name, val)
select 'setting', 'other_field_keywords', to_jsonb(other_field_keywords) from public.bid_settings where id = 1;
commit;
select kind, name, length(def) from backup.bid_tune1_20261214;
