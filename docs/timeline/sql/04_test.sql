-- 시험 — 로컬 Postgres 전용(운영에서 실행하지 말 것). test/run_db.sh 가 빈 DB 에 04_local_stub.sql → 02 → 이 파일 순으로 돌린다.
\set ON_ERROR_STOP on
create temp table res(n serial, t text, ok boolean);
grant all on res to public; grant all on sequence res_n_seq to public;
create function pg_temp.t(p text, ok boolean) returns void language sql as $$ insert into res(t, ok) values (p, coalesce(ok, false)) $$;
create function pg_temp.err(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
grant execute on all functions in schema pg_temp to public;

-- 준비: 1=PM 2=직원 3=관리팀 4=협력업체 5=관리자  / 용역 a(PM=1) b(PM 없음)
insert into users(id, name, role) values (u(1),'가','employee'),(u(2),'나','employee'),(u(3),'다','manager'),(u(4),'라','contractor'),(u(5),'마','admin');
insert into perms values (u(3)),(u(5));
insert into projects(id, name, mgmt_no, pm_id) values (u(11),'A','27-101',u(1)),(u(12),'B',null,null);
insert into chat_messages(id, project_id, author_id, author_name, kind, body, created_at) values
 (u(21),u(11),u(2),'나','text','착수계 제출','2027-01-05 10:00+09'),
 (u(22),u(11),u(2),'나','text','12~13일 측량완료','2027-01-14 00:30+09'),
 (u(23),u(11),u(1),'가','text','네','2027-01-14 11:00+09'),
 (u(24),u(12),u(2),'나','text','협의','2026-12-31 23:50+09'),
 (u(25),u(11),u(2),'나','text','추가 설명','2027-01-14 12:00+09');
insert into chat_messages(id, project_id, kind, body, sys_type) values (u(26),u(11),'system','상태','status');

set role authenticated;
select me(2);
select pg_temp.t('정리 전 글 4건(시스템 제외)', jsonb_array_length(timeline_project(u(11))->'raw') = 4);
select pg_temp.t('한국 날짜', timeline_project(u(11))->'raw'->2->>'date' = '2027-01-14');
select pg_temp.t('직원 2027 = 3건', jsonb_array_length(timeline_person(u(2),2027)->'raw') = 3);
select pg_temp.t('직원 2026 = 1건(한국시간)', jsonb_array_length(timeline_person(u(2),2026)->'raw') = 1);
select pg_temp.t('첫 해 2026', (timeline_person(u(2),2027)->>'first_year')::int = 2026);
select pg_temp.t('직원 표 직접 넣기 거부', pg_temp.err($$insert into project_timeline(project_id,work_date,kind,content) values (u(11),'2027-01-01','field','x')$$) = '42501');
select pg_temp.t('직원 표 직접 고치기 거부', pg_temp.err($$update project_timeline set content='x'$$) = '42501');
reset role;

-- 정리해서 저장(Claude 가 하는 일)
insert into project_timeline(id, project_id, work_date, work_end, kind, content, people, source_ids) values
 (u(31),u(11),'2027-01-05',null,'admin','착수계 제출',array[u(2)],array[u(21)]),
 (u(32),u(11),'2027-01-12','2027-01-13','field','현황측량 완료',array[u(2),u(1)],array[u(22),u(25)]);
insert into project_timeline_skips values (u(23));

set role authenticated;
select me(2);
select pg_temp.t('정리 뒤 미정리 0', jsonb_array_length(timeline_project(u(11))->'raw') = 0);
select pg_temp.t('정리된 줄 2, 최신순', timeline_project(u(11))->'rows'->0->>'content' = '현황측량 완료');
select pg_temp.t('담당 이름 순서', timeline_project(u(11))->'rows'->0->'names' = '["나","가"]');
select pg_temp.t('쓴 직원은 고칠 수 없음', (timeline_project(u(11))->>'can_edit')::boolean = false);
select pg_temp.t('쓴 직원 수정 거부', pg_temp.err($$select timeline_update(u(31),'2027-01-05',null,'admin','x','{}',null)$$) = '42501');
select me(1);
select pg_temp.t('동행자에게도 보임', jsonb_array_length(timeline_person(u(1),2027)->'rows') = 1);
select pg_temp.t('PM 수정', pg_temp.err($$select timeline_update(u(31),'2027-01-06','2027-01-06','admin',' 착수계 제출(문서24) ',array[u(2)],' 외부 ')$$) = 'ok');
select pg_temp.t('수정 결과', (select work_date='2027-01-06' and work_end is null and content='착수계 제출(문서24)' and people_text='외부' and updated_by=u(1) from project_timeline where id=u(31)));
select pg_temp.t('끝 날짜가 앞이면 거부', pg_temp.err($$select timeline_update(u(31),'2027-01-06','2027-01-01','admin','x','{}',null)$$) = '23514');
select pg_temp.t('없는 직원 거부', pg_temp.err($$select timeline_update(u(31),'2027-01-06',null,'admin','x',array[u(99)],null)$$) = '22023');
select me(3);
select pg_temp.t('관리팀 고칠 수 있음', (timeline_project(u(12))->>'can_edit')::boolean);
select pg_temp.t('직원 목록 = 협력업체·관리자 뺌', timeline_staff() @> '[{"name":"나"}]' and jsonb_array_length(timeline_staff()) = 3);
select me(5);
select pg_temp.t('관리자는 본인이 보임', jsonb_array_length(timeline_staff()) = 4);
select me(4);
select pg_temp.t('협력업체 용역 거부', pg_temp.err('select timeline_project(u(11))') = '42501');
select pg_temp.t('협력업체 직원 거부', pg_temp.err('select timeline_person(u(2),2027)') = '42501');
select pg_temp.t('협력업체 목록 거부', pg_temp.err('select timeline_staff()') = '42501');
select pg_temp.t('협력업체 수정 거부', pg_temp.err($$select timeline_update(u(31),'2027-01-06',null,'admin','x','{}',null)$$) = '42501');
select pg_temp.t('협력업체 표 0줄', (select count(*) from project_timeline) = 0);
reset role;

-- 원래 글이 바뀔 때
update chat_messages set body='착수계 다시 제출' where id=u(21);
select pg_temp.t('글 수정 → 다시 확인', (select needs_check from project_timeline where id=u(31)));
update chat_messages set deleted=true, body='' where id=u(25);
select pg_temp.t('바탕 글 일부 삭제 → 다시 확인', (select needs_check and not hidden from project_timeline where id=u(32)));
update chat_messages set deleted=true, body='' where id=u(22);
select pg_temp.t('바탕 글 모두 삭제 → 줄이 빠짐', (select hidden and hidden_reason='source' from project_timeline where id=u(32)));
update chat_messages set body='사실은 보완요청 옴' where id=u(23);
set role authenticated; select me(1);
select pg_temp.t('뺀 글을 고치면 다시 미정리', timeline_project(u(11))->'raw'->0->>'content' = '사실은 보완요청 옴');
select pg_temp.t('PM 이 줄 빼기', pg_temp.err($$select timeline_update(u(31),null,null,null,null,null,null,true)$$) = 'ok');
select pg_temp.t('뺀 줄의 글은 미정리로 돌아오지 않음', jsonb_array_length(timeline_project(u(11))->'raw') = 1 and jsonb_array_length(timeline_project(u(11))->'rows') = 0);
reset role;
set role anon;
select pg_temp.t('로그인 전 거부', pg_temp.err('select timeline_project(u(11))') = '42501');
reset role;
select case when ok then 'PASS ' else 'FAIL ' end || t from res order by n;
select count(*) filter (where ok) || '/' || count(*) from res;
