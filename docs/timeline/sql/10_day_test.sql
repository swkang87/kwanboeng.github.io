-- 08 시험 — 로컬 Postgres 전용(04_local_stub → 02 → 05 → 08 뒤)
\set ON_ERROR_STOP on
create temp table res(n serial, t text, ok boolean);
create function pg_temp.t(p text, ok boolean) returns void language sql as $$ insert into res(t, ok) values (p, coalesce(ok, false)) $$;
create function pg_temp.err(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function pg_temp.k(m date, k text) returns jsonb language sql as $$ select timeline_month(m) -> k $$;
insert into users(id, name, role) values (u(1),'가','employee'),(u(2),'나','employee'),(u(4),'라','contractor');
insert into projects(id, name, mgmt_no) values (u(11),'A','26-101'),(u(12),'B',null);
insert into chat_messages(id, project_id, author_id, author_name, kind, body, created_at) values
 (u(21),u(11),u(1),'가','text','3월 첫 글','2026-03-01 00:10+09'),(u(22),u(11),u(1),'가','text','2월 끝 글','2026-02-28 23:50+09'),
 (u(23),u(12),u(2),'나','text','정리한 글','2026-03-10 10:00+09'),(u(24),u(12),u(2),'나','text','뺀 글','2026-03-10 11:00+09'),
 (u(28),u(12),u(2),'나','text','3월 끝 글','2026-03-31 23:59+09');
insert into chat_messages(id, project_id, author_id, kind, body, deleted, created_at) values (u(25),u(11),u(1),'text','',true,'2026-03-05 10:00+09');
insert into chat_messages(id, project_id, kind, body, sys_type, created_at) values
 (u(26),u(11),'system','계약 변경 1차','contract','2026-03-26 10:00+09'),(u(27),u(11),'system','공정률 30%','weekly','2026-03-26 10:00+09'),
 (u(29),u(11),'system','상태','status','2026-03-27 10:00+09');
insert into project_timeline(id, project_id, work_date, work_end, kind, content, people, source_ids) values
 (u(31),u(12),'2026-02-27','2026-03-02','site','달을 걸친 측량',array[u(2),u(1)],array[u(23)]),
 (u(32),u(12),'2026-03-20',null,'site','뺀 줄',array[u(2)],'{}'),(u(33),u(11),'2026-04-01',null,'site','4월',array[u(2)],array[u(29)]);
update project_timeline set hidden = true where id = u(32);
insert into project_timeline_skips values (u(24));
insert into leave_requests(id, user_id, type, start_date, end_date, days, reason, status) values
 (u(71),u(2),'연차','2026-03-30','2026-04-02',4,'비밀사유','approved'),(u(72),u(2),'연차','2026-03-12','2026-03-12',1,'비밀사유','cancelled'),
 (u(73),u(4),'연차','2026-03-12','2026-03-12',1,'비밀사유','approved');
insert into staff_status_log(user_id, status, destination, changed_at, return_at) values (u(1),'out','시청','2026-03-26 09:00+09','2026-03-26 15:00+09');
select me(1);
select pg_temp.t('대화 글 = 한국시간으로 그 달', (select jsonb_agg(x->>'id') from jsonb_array_elements(pg_temp.k('2026-03-15','raw')) x) = jsonb_build_array(u(21),u(28)));
select pg_temp.t('쓴 사람 이름', pg_temp.k('2026-03-15','raw')->0->'names' = '["가"]');
select pg_temp.t('달을 걸친 줄은 두 달 모두', jsonb_array_length(pg_temp.k('2026-02-01','rows')) = 1 and jsonb_array_length(pg_temp.k('2026-03-01','rows')) = 1);
select pg_temp.t('담당 이름', pg_temp.k('2026-03-01','rows')->0->'names' = '["나","가"]');
select pg_temp.t('저절로 남는 소식은 고른 종류만 · 정리한 것 제외', jsonb_array_length(pg_temp.k('2026-03-01','sys')) = 1 and pg_temp.k('2026-03-01','sys')->0->>'content' = '계약 변경 1차');
select pg_temp.t('출장·외근·휴가와 이름, 취소·협력업체 제외', (select count(*) = 2 and bool_or(x->'names' = '["가"]' and x->>'kind' = 'out') and bool_or(x->'names' = '["나"]' and x->>'kind' = 'leave') from jsonb_array_elements(pg_temp.k('2026-03-01','away')) x));
select pg_temp.t('사유가 나가지 않음', timeline_month('2026-03-01')::text not like '%비밀사유%');
select pg_temp.t('빈 달', timeline_month('2020-01-01') = '{"rows":[],"raw":[],"sys":[],"away":[]}');
select pg_temp.t('날짜 없으면 거부', pg_temp.err('select timeline_month(null)') = '22023');
select me(4);
select pg_temp.t('협력업체 거부', pg_temp.err($$select timeline_month('2026-03-01')$$) = '42501');
select pg_temp.t('로그인 전 실행 권한 없음', not has_function_privilege('anon','timeline_month(date)','execute') and has_function_privilege('authenticated','timeline_month(date)','execute'));
select case when ok then 'PASS ' else 'FAIL ' end || t from res order by n;
select count(*) filter (where ok) || '/' || count(*) from res;
