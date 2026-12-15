-- 입찰관리 tune4 — 스냅샷(백업 표에 지금 상태 기록만, 데이터 변경 없음)
-- 영향 범위: backup.bid_tune4_20261215 새 표 하나(읽기 전용 기록)
create table if not exists backup.bid_tune4_20261215 (kind text, name text, def text, saved_at timestamptz default now());
insert into backup.bid_tune4_20261215(kind, name, def)
select 'constraint', conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.bid_notice_texts'::regclass and contype = 'c'
union all select 'cron', jobname, schedule || ' | ' || command from cron.job
union all select 'size', 'bid_notice_texts', pg_total_relation_size('public.bid_notice_texts')::text
union all select 'size', 'database', pg_database_size(current_database())::text;
