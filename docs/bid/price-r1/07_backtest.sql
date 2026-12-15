-- 입찰관리 price-r1 — Q6 백테스트 입력 내보내기(읽기만). 계산은 10_backtest.py(파이썬, 의존성 없음)가 한다.
-- 낙찰 판정: 우리가 투찰 사정률 x 로 냈다면 a ≤ x < c(= 우리를 뺀 경쟁사 정상 투찰 중 최저, 없으면 1000 = 늘 낙찰).
--   경쟁사 투찰은 실제 그대로, 우리 실제 투찰은 뺀다. 적격심사 통과는 된다고 본다(1순위 = 낙찰).
-- 처음 판은 백테스트 전체(④ 단골 회피 포함)를 SQL 한 문장으로 했으나 MCP 한 번 60초를 넘어(시간 초과 3번) 입력만 SQL 로 뽑도록 나눴다.
-- 나누는 날짜 = 마지막 개찰일 − 183일(지금 2026-06-14). 지시서의 「앞 30개월 / 뒤 6개월」은 결과가 아직 20개월치라 「앞 전부(약 14개월) / 뒤 6개월」.
-- 결과 파일은 저장소 밖에 둔다(공고번호·우리 투찰 사정률이 들어 있음).

-- ① 공고 줄 + 앞 기간 단골(분야·낙찰방식에서 앞 기간 공고 10건 이상, 참여율 20% 이상) — 'N|…' / 'R|…' 로 시작하는 줄
with v0 as materialized (select * from public.bid_res_v_notice where field is not null and a is not null),
v as (select notice_no, field, tier from v0 where open_day < date '2026-06-14'),
lr as (select notice_no, max(rbid_no) rb from public.bid_res_bids group by 1),
bb as materialized (select v.field, v.tier, x.bizno, round(x.bid_rate * 100)::int bi
       from public.bid_res_bids x join lr on lr.notice_no = x.notice_no and lr.rb = x.rbid_no join v on v.notice_no = x.notice_no
       where not x.is_ours and x.bid_rate between 97 and 103),
tn as (select field, tier, count(*) n from v group by 1, 2),
reg as (select bb.field, bb.tier, bb.bizno, count(*) k from bb join tn using (field, tier) where tn.n >= 10 group by 1, 2, 3, tn.n having count(*)::numeric / tn.n >= 0.2)
select 'N|' || concat_ws('|', notice_no, field, tier, open_day, a, coalesce(c_min, 1000), bidders, has_ours::int, coalesce(our_rate::text,'')) line from v0
union all
select 'R|' || field || '|' || tier || '|' || (select n from tn where tn.field = r.field and tn.tier = r.tier) || '|' || left(md5(bizno), 6) || '|' || k || '|' ||
  (select string_agg(bi::text, ',' order by bi) from bb where bb.field = r.field and bb.tier = r.tier and bb.bizno = r.bizno)
from reg r;

-- ② ③ 빈 자리 값(분야별): 앞 기간 「a ≤ x」 비율이 0.5 이상인 x 중, 바로 아래 0.05%p 안 경쟁사 투찰 수가 가장 적은 x
with
v as materialized (select v.notice_no, v.field, v.a from public.bid_res_v_notice v where v.field is not null and v.a is not null and v.open_day < date '2026-06-14'),
lr as (select notice_no, max(rbid_no) rb from public.bid_res_bids group by 1),
bb as materialized (select v.field, greatest(0, least(302, floor((x.bid_rate - 98.5) * 100)::int + 1)) bi
       from public.bid_res_bids x join lr on lr.notice_no = x.notice_no and lr.rb = x.rbid_no join v on v.notice_no = x.notice_no where not x.is_ours),
g as (select i, round(98.5 + (i - 1) / 100.0, 2) x from generate_series(1, 301) i),
hb as (select field, bi, count(*) c from bb group by 1, 2),
fa as (select v.field, g.i, g.x, avg((v.a <= g.x)::int) fx from v cross join g where g.x between 99 and 101 group by 1, 2, 3),
dens as (select fa.field, fa.x, fa.fx, coalesce((select sum(c) from hb where hb.field = fa.field and hb.bi between fa.i - 5 and fa.i - 1), 0) d from fa where fa.fx >= 0.5),
s3 as (select distinct on (field) field, x, d, fx from dens order by field, d, fx desc)
select string_agg(field || '=' || x, ',') from s3;   -- → 10_backtest.py --x3 에 그대로

-- 실행: ① 결과의 N 줄 → notices.txt, R 줄 → regulars.txt (앞 'N|'·'R|' 뗌)
--       python 10_backtest.py notices.txt regulars.txt --cut 2026-06-14 --x3 <② 값> --out results/q6.json
--       보조(달 하나 빼고 정하기): 10_backtest.py 의 loo_month(notices.txt, results/q6_loo.json)
