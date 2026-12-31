-- 로컬 Postgres 전용 시험(가짜 자료)
\set ON_ERROR_STOP on
create temp table res(n serial, t text, ok boolean);
create function pg_temp.t(p text, ok boolean) returns void language sql as $$ insert into res(t, ok) values (p, coalesce(ok, false)) $$;
create function pg_temp.err(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
-- 한 사람 한 달: src 별 건수
create function pg_temp.c(p uuid, s text, a date default '2026-03-01', b date default '2026-03-31') returns bigint language sql as $$
  select count(*) from jsonb_array_elements(worklog_days(a, b, p, null, array['보고회']) -> 'items') i where i ->> 'src' = s $$;
insert into app_settings values (1, '본부');
insert into teams values (1, '본부'), (2, '가팀'), (3, '나팀');
insert into users(id, name, role, team_id, leave_date) values (u(1),'직원1','employee',2,null),(u(2),'직원2','employee',3,null),(u(3),'팀장','manager',2,null),
 (u(4),'협력','contractor',2,null),(u(5),'본부직원','employee',1,null),(u(6),'지난퇴사','employee',2,'2026-02-10'),(u(7),'역할없음',null,2,'2026-03-10');
insert into perms(id, k) values (u(3), 'worklog_all'), (u(5), 'worklog_admin');
insert into projects(id, name, mgmt_no, pm_id) values (u(11),'A','26-101',u(1)),(u(12),'B',null,u(2));
insert into chat_messages(id, project_id, author_id, author_name, kind, body, created_at) values
 (u(21),u(11),u(1),'직원1','text','첫 글','2026-03-01 00:10+09'),(u(22),u(11),u(1),'직원1','text','앞 달','2026-02-28 23:50+09'),(u(23),u(11),u(1),'직원1','text','정리됨','2026-03-05 10:00+09'),(u(24),u(11),u(1),'직원1','text','끝 글','2026-03-31 23:59+09');
insert into project_timeline(project_id, work_date, work_end, kind, content, people, source_ids) values (u(11),'2026-02-27','2026-03-02','site','현장 측량',array[u(1),u(2)],array[u(23)]);
insert into leave_requests values (u(31),u(1),'연차','2026-03-12','2026-03-12',null,null,1,'비밀 사유','approved');
insert into weekly_reports(project_id, progress_pct, prev_pct, reported_by, created_at) values (u(11),52,45,u(1),'2026-03-08 15:30'),(u(11),50,45,u(1),'2026-03-31 15:00'),(u(12),10,10,u(2),'2026-03-08 01:00');
insert into official_letters(issued_date, doc_no, title, author_id, status, imported, kind) values ('2026-03-03','가-1','협의 요청',u(1),'issued',false,'letter'),('2026-03-03','가-2','임시',u(1),'draft',false,'number_only'),
 ('2026-03-03','가-3','취소',u(1),'canceled',false,'letter'),('2026-03-03','가-4','옮긴 것',u(1),'issued',true,'number_only'),('2026-03-03','가-5','서류 공문',u(1),'issued',false,'doc');
insert into doc_issue_logs(created_at, created_by, doc_type, project_id, title, detail) values ('2026-03-04 10:00+09',u(1),'chaksu',u(11),'A','{}'),('2026-03-04 11:00+09',u(1),'chaksu',u(11),'A','{"reissue_of":1}'),('2026-03-04 12:00+09',u(1),'chaksu',u(11),'A',null);
insert into project_events(project_id, type, title, event_date) values (u(11),'보고회','중간보고','2026-03-20'),(u(11),'기타','다른 일','2026-03-20'),(u(11),'보고회','먼 뒷날','2099-03-20');
insert into shared_todos(title, scope, status, completed_by, completed_at) values ('세금 신고','admin','완료',u(5),'2026-03-10 09:00+09'),('진행 중','admin','진행중',u(5),null),('다른 범위','worklog','완료',u(5),'2026-03-10 09:00+09');
insert into work_logs(user_id, log_date, tasks, issues, overtime, overtime_start, overtime_end, overtime_reason) values
 (u(1),'2026-03-06','[{"content":"도면"}]','',true,'18:30','21:10','납품'),(u(1),'2026-03-07','[]','',false,null,null,null);
insert into admin_work_logs(user_id, log_date, tasks, issues) values (u(5),'2026-03-06','[{"content":"정산"}]','');
grant all on res, res_n_seq to authenticated, anon;
set role authenticated;
select me(1);
select pg_temp.t('본인: 대화 2 · 정리 1 · 휴가 1', pg_temp.c(u(1),'chat')=2 and pg_temp.c(u(1),'tl')=1 and pg_temp.c(u(1),'away')=1);
select pg_temp.t('본인: 주간보고 한국 날짜(3/9 하나, 4/1 은 빠짐)', pg_temp.c(u(1),'weekly')=1 and (select i->>'date' from jsonb_array_elements(worklog_days('2026-03-01','2026-03-31',u(1))->'items') i where i->>'src'='weekly')='2026-03-09');
select pg_temp.t('본인: 공문 2(취소·옮긴 것·서류 공문 뺌) · 임시 표시', pg_temp.c(u(1),'letter')=2);
select pg_temp.t('본인: 서류 2(다시 내려받기 뺌) · 보고회 1(뒷날·다른 종류 뺌)', pg_temp.c(u(1),'doc')=2 and pg_temp.c(u(1),'event')=1 and pg_temp.c(u(1),'event','2099-03-01','2099-03-31')=0);
select pg_temp.t('본인: 초과근무·직접 쓴 일지 보임, 빈 일지는 줄 없음', pg_temp.c(u(1),'ot')=1 and pg_temp.c(u(1),'hand')=1);
select pg_temp.t('휴가 사유는 나오지 않음', worklog_days('2026-03-01','2026-03-31',u(1))::text not like '%비밀 사유%');
select pg_temp.t('팀 보기: 협력업체·그 전에 퇴사한 사람 빠짐, 기간 중 퇴사자는 나옴', (select jsonb_agg(p->>'name' order by p->>'name') from jsonb_array_elements(worklog_days('2026-03-01','2026-03-31',null,array['가팀'])->'people') p) = '["역할없음", "직원1", "팀장"]');
select pg_temp.t('직원은 관리팀 일지를 못 봄(사람·팀 둘 다)', jsonb_array_length(worklog_days('2026-03-01','2026-03-31',u(5))->'people')=0 and jsonb_array_length(worklog_days('2026-03-01','2026-03-31',null,array['본부'])->'items')=0);
select pg_temp.t('협력업체 일지는 없음', jsonb_array_length(worklog_days('2026-03-01','2026-03-31',u(4))->'people')=0);
select pg_temp.t('기간 63일 넘으면 막힘', pg_temp.err($q$select worklog_days('2026-01-01','2026-06-01',u(1))$q$)='22023');
select pg_temp.t('사람·팀이 없으면 막힘', pg_temp.err($q$select worklog_days('2026-01-01','2026-01-31')$q$)='22023');
select me(2);
select pg_temp.t('동료: 자동 기록은 보임, 초과근무·직접 쓴 일지는 안 보임', pg_temp.c(u(1),'chat')=2 and pg_temp.c(u(1),'letter')=2 and pg_temp.c(u(1),'ot')=0 and pg_temp.c(u(1),'hand')=0);
select pg_temp.t('동행자에게도 정리한 기록이 나옴', pg_temp.c(u(2),'tl')=1);
select me(3);
select pg_temp.t('팀장: 초과근무·직접 쓴 일지 보임, 관리팀 일지는 안 보임', pg_temp.c(u(1),'ot')=1 and pg_temp.c(u(1),'hand')=1 and pg_temp.c(u(5),'hand_admin')=0);
select me(5);
select pg_temp.t('관리팀: 할 일 1 · 직접 쓴 일지 1', pg_temp.c(u(5),'todo')=1 and pg_temp.c(u(5),'hand_admin')=1);
select me(4);
select pg_temp.t('협력업체는 막힘', pg_temp.err($q$select worklog_days('2026-03-01','2026-03-31',u(1))$q$)='42501');
reset role; set role anon;
select pg_temp.t('로그인 전은 막힘', pg_temp.err($q$select worklog_days('2026-03-01','2026-03-31',null,array['가팀'])$q$)='42501');
reset role;
select (case when ok then 'PASS ' else 'FAIL ' end) || t from res order by n;
do $$ begin if exists (select 1 from pg_temp.res where not ok) then raise exception '실패 있음'; end if; end $$;
