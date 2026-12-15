-- 입찰관리 rule2 — 스냅샷(백업 표에 지금 값 기록만, 데이터 변경 없음)
-- 영향 범위: backup.bid_rule2_20261215(함수 정의·설정) · backup.bid_rule2_judg_20261215(판정 전 값 — 열린 공고 + 정답표 20건)
create table if not exists backup.bid_rule2_20261215 (kind text, name text, def text, saved_at timestamptz default now());
insert into backup.bid_rule2_20261215(kind, name, def)
values ('function', 'bid_judge_notice', pg_get_functiondef('public.bid_judge_notice(uuid)'::regprocedure)),
       ('setting', 'work_keywords', (select array_to_string(work_keywords, E'\n') from public.bid_settings where id = 1));
create table if not exists backup.bid_rule2_judg_20261215 as
select j.notice_id, n.notice_no, n.title, j.verdict, j.reasons, j.badges, now() as saved_at
  from public.bid_notice_judgments j join public.bid_notices n on n.id = j.notice_id
  left join public.bid_notice_rank k on k.notice_id = n.id
 where n.is_latest and not n.canceled and (coalesce(n.bid_close_at, k.close_eff) > now()
   or n.notice_no in ('R26BK01853998','R26BK01866040','R26BK01869663','R26BK01877267','R26BK01879545','R26BK01881908','R26BK01883276','R26BK01885988','R26BK01885997','R26BK01886308',
                      'R26BK01888404','R26BK01888999','R26BK01890072','R26BK01891541','R26BK01892084','R26BK01892655','R26BK01893146','R26BK01893946','R26BK01896620','R26BK01897541'));
