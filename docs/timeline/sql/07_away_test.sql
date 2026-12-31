-- 05 시험 — 로컬 Postgres 전용(04_local_stub → 02 → 05 뒤)
\set ON_ERROR_STOP on
create temp table res(n serial, t text, ok boolean);
create function pg_temp.t(p text, ok boolean) returns void language sql as $$ insert into res(t, ok) values (p, coalesce(ok, false)) $$;
create function pg_temp.err(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function pg_temp.a(i int, y int default 2026) returns jsonb language sql as $$ select timeline_person(u(i), y)->'away' $$;
create function pg_temp.lg(i int, s text, dst text, at timestamptz, r timestamptz default null) returns void language sql as $$
  insert into staff_status_log(user_id, status, destination, changed_at, return_at) values (u(i), s, dst, at, r) $$;
insert into users(id, name, role) select u(i), 'x' || i, case i when 9 then 'contractor' else 'employee' end from generate_series(1, 12) i;
select me(1);
-- 1: 하루 외근(복귀 시각) · 회의는 빠짐
select pg_temp.lg(1,'out','시청','2026-03-02 09:00+09','2026-03-02 15:00+09'), pg_temp.lg(1,'meet',null,'2026-03-03 10:00+09'), pg_temp.lg(1,'office',null,'2026-03-03 11:00+09');
select pg_temp.t('외근 하루 · 회의 제외', jsonb_array_length(pg_temp.a(1)) = 1 and pg_temp.a(1)->0->>'date' = '2026-03-02' and pg_temp.a(1)->0->>'end' is null and pg_temp.a(1)->0->>'content' = '시청');
-- 2: 잘못 눌러 5분 안에 되돌림 / 행선지 바로 고침 / 같은 날 다시 같은 곳
select pg_temp.lg(2,'trip','서울','2026-03-02 09:00+09'), pg_temp.lg(2,'office',null,'2026-03-02 09:05+09'),
  pg_temp.lg(2,'out','김해','2026-03-04 09:00+09'), pg_temp.lg(2,'out','김해시청','2026-03-04 09:03+09'), pg_temp.lg(2,'office',null,'2026-03-04 11:00+09'),
  pg_temp.lg(2,'out','김해시청','2026-03-04 13:00+09'), pg_temp.lg(2,'office',null,'2026-03-04 15:00+09');
select pg_temp.t('잘못 누름·고침·반복 → 한 줄', jsonb_array_length(pg_temp.a(2)) = 1 and pg_temp.a(2)->0->>'content' = '김해시청');
-- 3: 여러 날 출장, 복귀 시각만 늘림
select pg_temp.lg(3,'trip','제주','2026-04-06 09:00+09','2026-04-07 18:00+09'), pg_temp.lg(3,'trip','제주','2026-04-07 10:00+09','2026-04-08 18:00+09');
select pg_temp.t('출장 6~8일 한 줄', jsonb_array_length(pg_temp.a(3)) = 1 and pg_temp.a(3)->0->>'date' = '2026-04-06' and pg_temp.a(3)->0->>'end' = '2026-04-08');
-- 4: 복귀 시각 없는 외근은 그날만 / 5: 근무시간 밖에 사무실로 돌림(기록 없음)
select pg_temp.lg(4,'out','현장','2026-05-06 14:00+09');
select pg_temp.t('복귀 없는 외근 = 그날', pg_temp.a(4)->0->>'date' = '2026-05-06' and pg_temp.a(4)->0->>'end' is null);
select pg_temp.lg(5,'trip','대구','2026-05-06 09:00+09'); insert into staff_status values (u(5),'office',null,null,'2026-05-07 20:00+09');
select pg_temp.t('근무시간 밖 복귀 = 7일까지', pg_temp.a(5)->0->>'end' = '2026-05-07');
-- 6: 진행 중 출장은 오늘까지만
select pg_temp.lg(6,'trip','서울',now() - interval '1 day', now() + interval '5 days');
select pg_temp.t('앞으로의 날짜는 적지 않음', (select (timeline_person(u(6), extract(year from (now() at time zone 'Asia/Seoul') - interval '1 day')::int)->'away'->0->>'end')::date = (now() at time zone 'Asia/Seoul')::date));
select pg_temp.lg(10,'trip','방금',now() - interval '1 minute');
select pg_temp.t('방금 바꾼 출장은 바로 보임', jsonb_array_length(pg_temp.a(10, extract(year from now() at time zone 'Asia/Seoul')::int)) = 1);
-- 7: 휴가
insert into leave_requests(id, user_id, type, start_date, end_date, start_time, end_time, days, reason, status) values
 (u(71),u(7),'연차','2026-06-01','2026-06-03',null,null,3,'비밀사유','approved'),
 (u(72),u(7),'연차','2026-06-10','2026-06-10','09:00','13:00',0.5,'비밀사유','approved'),
 (u(73),u(7),'연차','2026-06-11','2026-06-11',null,null,1,'비밀사유','cancelled'),
 (u(74),u(7),'연차','2026-06-12','2026-06-12',null,null,1,'비밀사유','manager_approved'),
 (u(75),u(7),'연차','2026-06-13','2026-06-13',null,null,1,'비밀사유','rejected'),
 (u(76),u(7),'연차','2099-06-13','2099-06-13',null,null,1,'비밀사유','approved'),
 (u(77),u(7),'공가','2025-12-31','2026-01-02',null,null,2,'비밀사유','approved');
select pg_temp.t('승인된 휴가만(취소·반려·승인 전·앞날 제외)', jsonb_array_length(pg_temp.a(7)) = 3);
select pg_temp.t('시간 휴가 시각', pg_temp.a(7)->0->>'from' = '09:00' and pg_temp.a(7)->0->>'to' = '13:00');
select pg_temp.t('사유가 나가지 않음', timeline_person(u(7),2026)::text not like '%비밀사유%' and not (pg_temp.a(7)->0 ? 'reason'));
select pg_temp.t('해 걸친 휴가는 두 해 모두', jsonb_array_length(pg_temp.a(7,2025)) = 1 and jsonb_array_length(pg_temp.a(7,2099)) = 0);
select pg_temp.t('첫 해', (timeline_person(u(7),2026)->>'first_year') = '2025');
select pg_temp.t('기록 없음 = 빈 배열', pg_temp.a(8) = '[]'::jsonb);
grant select on users to public;
set role authenticated;
select me(9);
reset role;
select pg_temp.t('협력업체 거부', pg_temp.err('select timeline_person(u(1),2026)') = '42501');
select pg_temp.t('안쪽 함수 직접 호출 막힘', not has_function_privilege('authenticated','timeline_away(uuid,date,date)','execute') and has_function_privilege('authenticated','timeline_person(uuid,int)','execute') and not has_function_privilege('anon','timeline_person(uuid,int)','execute'));
select case when ok then 'PASS ' else 'FAIL ' end || t from res order by n;
select count(*) filter (where ok) || '/' || count(*) from res;
