-- 입찰관리 price-r1 — 분야별 연구 Q1~Q8 (다시 돌릴 수 있음 · 읽기만)
-- 기준 = 보기 bid_res_v_notice(개찰 결과를 받은 분야 공고, 같은 공고 재입찰은 마지막 회차) + bid_res_bids.
-- 각 구역은 따로 실행하고 결과(JSON)를 results/q*.json 에 저장한다(07_report.py 가 표·그림을 만든다).
-- 「투찰 사정률」 x = 투찰금액 ÷ (기초금액 × 하한율) × 100 · a = 예정가격 ÷ 기초금액 × 100(= 하한선 x).

-- ── Q1 판 모양 ────────────────────────────────────────────────
select field, count(*) n,
  count(*) filter (where tier = '소액수의') n_small, count(*) filter (where tier = '적격심사') n_qual,
  count(*) filter (where region_kind = '단독') n_solo, count(*) filter (where region_kind = '묶음') n_group,
  percentile_disc(array[0.1,0.25,0.5,0.75,0.9]) within group (order by base_amount) base_q,
  percentile_disc(array[0.1,0.25,0.5,0.75,0.9]) within group (order by bidders) bidders_q,
  min(bidders) bmin, max(bidders) bmax,
  percentile_disc(0.5) within group (order by bidders) filter (where region_kind = '단독') bidders_solo,
  percentile_disc(0.5) within group (order by bidders) filter (where region_kind = '묶음') bidders_group,
  percentile_disc(0.5) within group (order by bidders) filter (where tier = '소액수의') bidders_small,
  percentile_disc(0.5) within group (order by bidders) filter (where tier = '적격심사') bidders_qual,
  (select jsonb_object_agg(l, c) from (select coalesce(lwlt_rate::text, '없음') l, count(*) c from public.bid_res_v_notice v2 where v2.field = v.field group by 1 order by 2 desc limit 5) z) lwlt_top,
  round(avg(range_lo), 2) range_lo, round(avg(range_hi), 2) range_hi,
  min(open_day) first_day, max(open_day) last_day
from public.bid_res_v_notice v where field is not null group by field order by field;

-- ── Q2 실제 사정률(a) ─────────────────────────────────────────
-- (가) 분야별 분포 (나) 뽑힌 4개 평균 = a 인지 (다) 「15개 중 4개 평균」 이론값(범위 균등) (라) 발주기관별 평균 차이(기관 5건 이상)
with d as (select notice_no, avg(price::numeric) filter (where drawn) m, count(*) filter (where drawn) k, count(*) t from public.bid_res_prices group by 1)
select v.field, count(*) n, round(avg(a), 4) mean, round(stddev(a), 4) sd,
  percentile_cont(array[0.05,0.25,0.5,0.75,0.95]) within group (order by a) q,
  round(avg(range_hi - range_lo), 3) range_w,
  -- 이론: 범위 [lo,hi] 균등 15개 중 4개 비복원 평균의 표준편차 = (hi-lo)/sqrt(12) / 2 * sqrt(11/14)
  round(avg((range_hi - range_lo) / sqrt(12) / 2 * sqrt(11.0 / 14))::numeric, 4) sd_theory,
  count(*) filter (where abs(d.m / v.base_amount * 100 - v.a) < 0.001) n_avg4_match, count(d.k) filter (where d.k = 4) n_k4, count(d.t) filter (where d.t = 15) n_t15,
  (select jsonb_agg(jsonb_build_array(bin, c) order by bin) from (select floor(a * 4) / 4 bin, count(*) c from public.bid_res_v_notice v3 where v3.field = v.field group by 1) h) hist
from public.bid_res_v_notice v left join d using (notice_no) where v.field is not null group by v.field order by v.field;

select field, demand_name, count(*) n, round(avg(a), 3) mean, round(stddev(a), 3) sd
from public.bid_res_v_notice where field is not null group by 1, 2 having count(*) >= 5 order by 1, 3 desc;

-- (마) 「15개 중 4개 평균」 공정성: 공고마다 실제 15개 예비가격으로 만들 수 있는 4개 조합 1365개의 평균 중 실제 a 가 몇 번째(백분위)인지.
--      추첨이 고르면 백분위는 0~100 에 고르게 퍼진다(10칸 각 약 10%). 범위 이론 sd = 범위 폭 6%p(±3%) 균등 기준 0.768.
with p as (select notice_no, sno, price from public.bid_res_prices),
c as (select p1.notice_no, (p1.price + p2.price + p3.price + p4.price) / 4.0 m
      from p p1 join p p2 on p2.notice_no = p1.notice_no and p2.sno > p1.sno join p p3 on p3.notice_no = p1.notice_no and p3.sno > p2.sno
      join p p4 on p4.notice_no = p1.notice_no and p4.sno > p3.sno),
r as (select v.field, v.notice_no, 100.0 * avg((c.m < v.plan_price)::int) pct, count(*) k from public.bid_res_v_notice v join c using (notice_no) group by 1, 2)
select field, sum(c) n_notices, jsonb_agg(c order by d) deciles from (select field, least(floor(pct / 10), 9) d, count(*) c from r where k = 1365 group by 1, 2) z group by field order by field;

-- ── Q3 경쟁사(분야별 상위 30 — 참여 수 순) ──────────────────────
with lr as (select notice_no, max(rbid_no) rb from public.bid_res_bids group by 1),
b as (select x.*, v.field, v.w_amount, v.base_amount from public.bid_res_bids x join lr on lr.notice_no = x.notice_no and lr.rb = x.rbid_no join public.bid_res_v_notice v on v.notice_no = x.notice_no),
nf as (select field, count(*) n from public.bid_res_v_notice group by 1),
f as (select field, bizno, max(name) name, count(*) part, count(*) filter (where rmrk = '정상' and amount = w_amount) firsts,
        sum(amount) filter (where rmrk = '정상' and amount = w_amount) win_sum, bool_or(is_ours) ours
      from b group by 1, 2),
multi as (select bizno, count(distinct field) nfield from f where part >= 3 group by 1)
select field, jsonb_agg(jsonb_build_object('name', name, 'part', part, 'rate', round(100.0 * part / nf.n, 1), 'firsts', firsts, 'win_sum', coalesce(win_sum, 0),
         'multi', coalesce(m.nfield, 1), 'ours', ours) order by part desc) top
from (select f.*, row_number() over (partition by f.field order by part desc, firsts desc) rk from f) f join nf using (field) left join multi m using (bizno)
where rk <= 30 group by field, nf.n order by field;

-- ── Q4 업체별 투찰 습관(분야별 참여 상위 30, 참여 8건 이상) ────────
with lr as (select notice_no, max(rbid_no) rb from public.bid_res_bids group by 1),
b as (select x.*, v.field, v.open_day from public.bid_res_bids x join lr on lr.notice_no = x.notice_no and lr.rb = x.rbid_no join public.bid_res_v_notice v on v.notice_no = x.notice_no
      where x.bid_rate between 90 and 110),
f as (select field, bizno, max(name) name, count(*) n, round(avg(bid_rate), 3) mean, round(stddev(bid_rate), 3) sd,
        round(100.0 * count(*) filter (where below_floor) / count(*), 1) below_pct,
        count(distinct round(bid_rate, 2)) n_vals,
        round(avg(bid_rate) filter (where open_day < (select max(open_day) - 180 from public.bid_res_v_notice)), 3) mean_old,
        round(avg(bid_rate) filter (where open_day >= (select max(open_day) - 180 from public.bid_res_v_notice)), 3) mean_new
      from b group by 1, 2 having count(*) >= 8),
m as (select field, bizno, round(bid_rate, 2) v, count(*) c, row_number() over (partition by field, bizno order by count(*) desc) r from b group by 1, 2, 3),
top3 as (select field, bizno, sum(c) c3, jsonb_agg(jsonb_build_array(v, c) order by c desc) modes from m where r <= 3 group by 1, 2)
select f.field, jsonb_agg(jsonb_build_object('name', name, 'n', n, 'mean', mean, 'sd', sd, 'below', below_pct, 'vals', n_vals,
   'top3_pct', round(100.0 * t.c3 / n, 1), 'modes', t.modes, 'old', mean_old, 'new', mean_new,
   'type', case when 100.0 * t.c3 / n >= 30 or sd < 0.25 then '같은 자리' when sd >= 0.6 then '흩어짐' else '중간' end) order by n desc) firms
from (select *, row_number() over (partition by field order by n desc) rk from f) f join top3 t using (field, bizno)
where rk <= 30 group by f.field order by f.field;

-- ── Q5 밀집도(0.01%p 칸, 97~103) ─────────────────────────────
with lr as (select notice_no, max(rbid_no) rb from public.bid_res_bids group by 1),
b as (select x.bid_rate, v.field from public.bid_res_bids x join lr on lr.notice_no = x.notice_no and lr.rb = x.rbid_no join public.bid_res_v_notice v on v.notice_no = x.notice_no
      where x.bid_rate >= 97 and x.bid_rate < 103 and not x.is_ours)
select field, count(*) n, jsonb_object_agg(bin, c) hist from (
  select field, to_char(floor(bid_rate * 100) / 100, 'FM990.00') bin, count(*) c from b group by 1, 2) h group by field order by field;

-- ── Q6 전략 백테스트 → 07_backtest.sql(함수 없이 한 문장) ─────────

-- ── Q7 우리 성적 ─────────────────────────────────────────────
select field, count(*) n_ours, count(*) filter (where our_first) firsts, round(sum(1.0 / bidders), 2) expect,
  count(*) filter (where our_below) below, round(avg(our_rate), 3) mean_rate, round(stddev(our_rate), 3) sd_rate,
  -- 우리가 낸 자리의 붐빔: 같은 공고에서 우리 ±0.05%p 안 경쟁사 수 평균
  round(avg((select count(*) from public.bid_res_bids x where x.notice_no = v.notice_no and not x.is_ours and abs(x.bid_rate - v.our_rate) <= 0.05)), 2) near_005,
  round(avg((select count(*) from public.bid_res_bids x where x.notice_no = v.notice_no and not x.is_ours) * 0.1 / greatest((select max(bid_rate) - min(bid_rate) from public.bid_res_bids x where x.notice_no = v.notice_no and x.bid_rate between 97 and 103), 0.1)), 2) near_005_uniform,
  count(*) filter (where our_rate >= a and our_rate < c_min) would_win_check
from public.bid_res_v_notice v where has_ours and field is not null group by field order by field;

-- ── Q8 그 밖 ─────────────────────────────────────────────────
select field, count(*) n, count(*) filter (where first_dropped) first_dropped, count(*) filter (where n_tie > 1) ties,
  round(100.0 * sum(n_below) / nullif(sum(bidders), 0), 1) below_pct,
  round(avg(c_min - a) filter (where c_min is not null), 4) gap_mean,
  percentile_cont(0.5) within group (order by w_rate - a) gap_median,
  count(*) filter (where n_normal = 0) no_valid
from public.bid_res_v_notice where field is not null group by field order by field;
