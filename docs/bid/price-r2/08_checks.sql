-- 입찰관리 price-r2 — 대조·점검 조회(읽기만, 다시 돌릴 수 있음). 결과 숫자는 report.md 「1. 대조·보정·점검」.

-- ① 고래 「나의투찰결과」(backup.golae_mybids_20261215, 533줄) ↔ 우리 결과 표 — 부산 · 투찰한 공고(my_rank 0·빈칸 = 투찰 안 함)
with g as (select * from backup.golae_mybids_20261215 where region like '%부산%' and coalesce(my_rank, 0) <> 0)
select count(*) bid_busan, count(*) filter (where notice_no like 'R%') g2b, count(n.notice_no) in_db,
       count(*) filter (where n.field is not null) in_field, count(*) filter (where n.status = 'done') done
from g left join public.bid_res_notices n using (notice_no);

-- ② 결과를 받은 공고: 우리 투찰 표시 · 금액 · 하한 미달 · 참여 수 · 실제 사정률 · 기초금액이 고래와 같은가
with g as (select * from backup.golae_mybids_20261215),
o as (select b.notice_no ono, max(b.amount) filter (where b.is_ours) our_amt, bool_or(b.is_ours) ours, bool_or(b.is_ours and b.below_floor) our_below, count(*) nb
      from public.bid_res_bids b where b.rbid_no = (select max(rbid_no) from public.bid_res_bids x where x.notice_no = b.notice_no) group by 1),
j as (select g.*, n.actual_rate a_db, n.base_amount base_db, o.* from g join public.bid_res_notices n using (notice_no) join o on o.ono = g.notice_no where n.status = 'done')
select count(*) matched, count(*) filter (where coalesce(my_rank, 0) <> 0 and ours) both_ours,
       count(*) filter (where coalesce(my_rank, 0) <> 0 and not coalesce(ours, false)) golae_only, count(*) filter (where coalesce(my_rank, 0) = 0 and ours) db_only,
       count(*) filter (where ours and my_amount = our_amt) amount_same, count(*) filter (where ours and (my_rank < 0) = our_below) below_same,
       count(*) filter (where bidders = nb) bidders_same, count(*) filter (where abs(actual_rate - a_db) < 0.0002) a_same, count(*) filter (where base_amount = base_db) base_same
from j;

-- ③ 고래 표의 이상한 값(1위 사정률 범위 밖 · 1위 < 실제 사정률)
select notice_no, region, my_rank, bidders, actual_rate, first_rate, suggest_rate
from backup.golae_mybids_20261215 where first_rate not between 95 and 105 or first_rate < actual_rate or first_rate - actual_rate > 2;

-- ④ 투찰 사정률(bid_rate) 95~105 밖 — 분야 · 구간별 줄 수
select coalesce(n.field, '(분야 밖)') field,
  case when b.bid_rate is null then '계산 못 함' when b.bid_rate < 50 then '<50' when b.bid_rate < 95 then '50~95'
       when b.bid_rate <= 105 then 'ok' when b.bid_rate < 120 then '105~120' else '120+' end bucket, count(*), count(distinct b.notice_no) notices
from public.bid_res_bids b join public.bid_res_notices n using (notice_no) group by 1, 2 order by 1, 2;

-- ⑤ 분야 표본 50건(분야 안 · 결과 받음/받을 예정, 고정 씨앗)
select n.field, left(n.title, 70) title, n.field_basis from public.bid_res_notices n
where n.field is not null and n.status in ('done', 'ready', 'wait_result') order by md5(n.notice_no || 'r2-sample') limit 50;

-- ⑥ 우리가 투찰한 부산 공고 중 분야 밖(남은 이유)
select n.status, left(n.title, 60) title, n.field_basis from backup.golae_mybids_20261215 g join public.bid_res_notices n using (notice_no)
where g.region like '%부산%' and coalesce(g.my_rank, 0) <> 0 and n.field is null;
