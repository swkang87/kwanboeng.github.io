-- 입찰관리 price-r2 — 분석 입력 내보내기(읽기만). 결과는 저장소 밖에 둔다(공고번호·업체 해시·우리 투찰이 들어 있음).
-- 한 줄 = 공고 하나: N|공고번호|분야|낙찰방식 묶음|개찰일|a(실제 사정률)|예가 하한%|예가 상한%|기초금액|하한율|참여 수|고래 제시 사정률|예비가격(번호:값:뽑힘;…)|투찰(업체해시:투찰사정률:우리;…)
--   투찰 = 마지막 재입찰 차수 · 유효(정상 · 낙찰하한선 미달 · 예가초과) 줄만 · 투찰 사정률이 있는 줄만. 업체해시 = md5(사업자번호) 앞 8자리.
--   실격(적격점수미달 · 서류미제출 · 금액표기착오 …)은 경쟁에서 뺀다(1순위 적격 탈락 0% — price-r1).
with lr as (select notice_no, max(rbid_no) rb from public.bid_res_bids group by 1),
v as (select n.* from public.bid_res_notices n where n.status = 'done' and n.field is not null and n.actual_rate is not null and n.base_amount > 0 and n.lwlt_rate > 0)
select 'N|' || concat_ws('|', v.notice_no, v.field,
  case when v.award_method like '소액수의%' then '소액수의' when v.award_method like '적격%' then '적격심사' else coalesce(split_part(v.award_method, '-', 1), '모름') end,
  (v.open_at at time zone 'Asia/Seoul')::date, v.actual_rate, coalesce(v.range_lo::text, ''), coalesce(v.range_hi::text, ''), v.base_amount, v.lwlt_rate,
  (select count(*) from public.bid_res_bids x join lr on lr.notice_no = x.notice_no and lr.rb = x.rbid_no where x.notice_no = v.notice_no),
  coalesce((select g.suggest_rate::text from backup.golae_mybids_20261215 g where g.notice_no = v.notice_no limit 1), ''),
  coalesce((select string_agg(p.sno || ':' || round(p.price::numeric / v.base_amount * 100, 5) || ':' || coalesce(p.drawn::int, 0), ';' order by p.sno) from public.bid_res_prices p where p.notice_no = v.notice_no), ''),
  (select string_agg(left(md5(x.bizno), 8) || ':' || x.bid_rate || ':' || x.is_ours::int, ';')
     from public.bid_res_bids x join lr on lr.notice_no = x.notice_no and lr.rb = x.rbid_no
     where x.notice_no = v.notice_no and x.bid_rate is not null and coalesce(x.rmrk, '정상') in ('정상', '낙찰하한선 미달', '예가초과'))) line
from v order by v.open_at;
