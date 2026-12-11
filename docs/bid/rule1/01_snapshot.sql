-- 입찰관리 2단계-b(규칙 판독) — 적용 전 스냅샷 (2026-12-11)
-- 영향 범위: 바꾸기 전 함수 본문 5개(bid_judge_notice · bid_ai_targets · bid_ai_usage · bid_list · bid_calendar)와
--            설정 값(bid_settings.other_field_keywords), 판정 건수를 backup.bid_rule1_20261211 에 보관한다. 업무 데이터 행은 읽지 않음.
-- 되돌리기(03_rollback.sql)는 이 표의 함수 본문을 그대로 다시 실행한다.
begin;
create schema if not exists backup;
create table if not exists backup.bid_rule1_20261211 (kind text not null, name text not null, def text, val jsonb, taken_at timestamptz not null default now(), primary key (kind, name));
insert into backup.bid_rule1_20261211 (kind, name, def)
select 'func', p.oid::regprocedure::text, pg_get_functiondef(p.oid)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('bid_judge_notice', 'bid_ai_targets', 'bid_ai_usage', 'bid_list', 'bid_calendar')
on conflict (kind, name) do nothing;
insert into backup.bid_rule1_20261211 (kind, name, val)
values ('setting', 'other_field_keywords', (select to_jsonb(other_field_keywords) from public.bid_settings where id = 1)),
       ('count', 'verdicts', (select jsonb_object_agg(verdict, c) from (select verdict, count(*) c from public.bid_notice_judgments group by 1) x)),
       ('count', 'alias_doc', (select to_jsonb(count(*)) from public.bid_license_alias where source = 'doc'))
on conflict (kind, name) do nothing;
revoke all on backup.bid_rule1_20261211 from public, anon, authenticated;
commit;
select kind, name, length(def) def_len, val from backup.bid_rule1_20261211 order by 1, 2;
