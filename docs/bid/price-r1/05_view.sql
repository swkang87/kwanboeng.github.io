-- 입찰관리 price-r1 — 분석용 보기(공고 한 줄 요약) · 다시 돌릴 수 있음
-- security_invoker = 보는 사람의 RLS 그대로(입찰관리 권한). 표를 바꾸지 않음.
-- 칸: a = 실제 사정률(예정가격 ÷ 기초금액, %) = 「낙찰하한 투찰 사정률」 — 투찰 사정률 x 가 a 이상이어야 하한을 넘음
--     c_min = 우리를 뺀 경쟁사 정상 투찰 중 가장 낮은 투찰 사정률 → 우리가 x 로 냈다면 a ≤ x < c_min 일 때 낙찰(같으면 추첨)
--     w_rate = 실제 1순위(정상 중 최저) 투찰 사정률 · win_gap = c_min − a(낙찰 창 폭, %p)
create or replace view public.bid_res_v_notice with (security_invoker = true) as
with lr as (select notice_no, max(rbid_no) rb from public.bid_res_bids group by 1),
b as (select x.* from public.bid_res_bids x join lr on lr.notice_no = x.notice_no and lr.rb = x.rbid_no)
select n.notice_no, n.title, n.field, n.sub_fields, n.field_basis, n.open_at, (n.open_at at time zone 'Asia/Seoul')::date open_day,
  n.org_name, n.demand_name, n.region_kind, n.regions, n.lwlt_rate, n.base_amount, n.plan_price, n.presmpt_price,
  n.actual_rate a, n.range_lo, n.range_hi, n.award_method,
  case when n.award_method like '소액수의%' then '소액수의' when n.award_method like '적격%' then '적격심사' else coalesce(split_part(n.award_method, '-', 1), '모름') end tier,
  count(b.*) bidders,
  count(*) filter (where b.rmrk = '정상') n_normal,
  count(*) filter (where b.below_floor) n_below,
  min(b.bid_rate) filter (where b.rmrk = '정상' and not b.is_ours) c_min,
  min(b.bid_rate) filter (where b.rmrk = '정상') w_rate,
  min(b.amount) filter (where b.rmrk = '정상') w_amount,
  max(b.bid_rate) filter (where b.is_ours) our_rate,
  bool_or(b.is_ours) has_ours,
  bool_or(b.is_ours and b.rmrk = '정상' and b.rank = 1) our_first,
  bool_or(b.is_ours and b.below_floor) our_below,
  exists (select 1 from b d where d.notice_no = n.notice_no and d.rmrk not in ('정상', '낙찰하한선 미달', '예가초과')
          and d.amount < (select min(amount) from b e where e.notice_no = n.notice_no and e.rmrk = '정상')) first_dropped,
  (select count(*) from b e where e.notice_no = n.notice_no and e.rmrk = '정상'
          and e.amount = (select min(amount) from b f where f.notice_no = n.notice_no and f.rmrk = '정상')) n_tie
from public.bid_res_notices n join b on b.notice_no = n.notice_no
where n.status = 'done'
group by n.notice_no;
revoke all on public.bid_res_v_notice from anon;
grant select on public.bid_res_v_notice to authenticated;
