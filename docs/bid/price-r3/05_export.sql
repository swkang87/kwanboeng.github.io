-- 입찰관리 price-r3 — 분석 입력 내보내기(읽기만). 결과는 저장소 밖에 둔다(공고번호 · 업체 해시 · 우리 투찰 · 투찰 시각).
-- 한 줄 = 공고 하나: N|공고번호|분야(없으면 other)|낙찰방식|개찰일|a|예가 하한%|예가 상한%|하한율|지역(단독·묶음)|고래 제시(95~105만)|투찰(해시:사정률:우리:투찰시각 epoch;…)
--   price-r2 와 달리 분야 밖(other) 공고도 넣는다(업체 무리는 분야를 가리지 않음). 투찰 = 마지막 재입찰 차수 · 유효(정상 · 하한 미달 · 예가초과).
with lr as (select notice_no, max(rbid_no) rb from public.bid_res_bids group by 1),
v as (select n.* from public.bid_res_notices n where n.status = 'done' and n.actual_rate is not null and n.base_amount > 0 and n.lwlt_rate > 0)
select 'N|' || concat_ws('|', v.notice_no, coalesce(v.field,'other'),
  case when v.award_method like '소액수의%' then '소액수의' when v.award_method like '적격%' then '적격심사' else coalesce(split_part(v.award_method, '-', 1), '모름') end,
  (v.open_at at time zone 'Asia/Seoul')::date, v.actual_rate, coalesce(v.range_lo::text, ''), coalesce(v.range_hi::text, ''), v.lwlt_rate, coalesce(v.region_kind,''),
  coalesce((select g.suggest_rate::text from backup.golae_mybids_20261215 g where g.notice_no = v.notice_no and g.suggest_rate between 95 and 105 limit 1), ''),
  (select string_agg(left(md5(x.bizno), 8) || ':' || x.bid_rate || ':' || x.is_ours::int || ':' || coalesce(extract(epoch from x.bid_at)::bigint::text,''), ';')
     from public.bid_res_bids x join lr on lr.notice_no = x.notice_no and lr.rb = x.rbid_no
     where x.notice_no = v.notice_no and x.bid_rate is not null and coalesce(x.rmrk, '정상') in ('정상', '낙찰하한선 미달', '예가초과'))) line
from v order by v.open_at;
