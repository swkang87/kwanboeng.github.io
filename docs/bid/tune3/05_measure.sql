-- 입찰관리 tune3 — 본문 뽑기 성공률·용량 재기(읽기만, 데이터 변경 없음)
-- 1) 형식·결과별
select coalesce(file_type, '?') as 형식, status as 결과, count(*) as 파일, round(avg(chars)) as 평균_글자
from public.bid_notice_texts group by 1, 2 order by 1, 2;

-- 2) 실패·글자 없음 사유
select file_type, left(error, 70) as 사유, count(*) from public.bid_notice_texts where status <> 'ok' group by 1, 2;

-- 3) 용량
select count(distinct notice_id) as 공고, count(*) as 파일,
       pg_size_pretty(pg_total_relation_size('public.bid_notice_texts')) as 디스크,
       pg_size_pretty(sum(octet_length(text))) as 글자_원래크기,
       round(pg_total_relation_size('public.bid_notice_texts')::numeric / nullif(count(distinct notice_id), 0)) as 공고당_디스크_바이트,
       pg_size_pretty(pg_database_size(current_database())) as DB_전체
from public.bid_notice_texts;

-- 4) 정리 후보(제안만 — 지우지 않음): 투찰마감이 지난 지 90일 넘은 공고의 본문
select count(*) as 줄, pg_size_pretty(coalesce(sum(octet_length(t.text)), 0)) as 글자
from public.bid_notice_texts t join public.bid_notices n on n.id = t.notice_id
where coalesce(n.bid_close_at, n.open_at) < now() - interval '90 days';

-- 5) 세종지방법원 지반조사용역(R26BK01886420)
select t.file_name, t.file_type, t.status, t.chars
from public.bid_notice_texts t join public.bid_notices n on n.id = t.notice_id
where n.notice_no = 'R26BK01886420' order by t.file_name;
