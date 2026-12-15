-- 입찰관리 price-r2 — 분야 보정(시험 조건: 우리가 투찰한 부산 공고는 모두 분야 안)
-- 영향 범위: bid_res_fields(규칙 칸 2개 추가 + 새 분야 ugsafety 1줄 + cm·design 제외/우선 낱말) · bid_res_field_of(함수 교체)
--            bid_res_notices 분류 칸(field · sub_fields · field_basis · status)만 다시 매김 + 공고 1건 추가(R26BK01285862)
--            받은 결과·투찰 줄은 바꾸지 않음. 새로 분야에 든 「기타」 공고는 status ready → 새벽 예약이 결과·업체 투찰을 받음.
-- 발견한 원인:
--   ① cm 제외 낱말 「전시」가 「교통안전시설」(교통안「전시」설) 안에 들어 있어 교통안전시설 감리가 빠졌음(부분 문자열 오류)
--   ② cm 제외 「기계」가 「부산항 기계시설 유지보수공사 감독권한대행」을, 「리모델링」이 「미술관 리모델링 … 조경공사 건설사업관리」를 뺌
--   ③ design 제외 「초등·중학·고등·학교·기타공사·교사·화장실」이 학교 외부환경·옹벽·스탠드·통학로·담장·교문 설계와 공원조성계획 실시설계를 뺌
--   ④ 지하안전평가(업종 4735)는 분야가 없어 「기타」
-- 고친 방법: 제외 낱말을 좁히고, 분야별 「우선 낱말」(force_keywords — 있으면 제외 낱말보다 우선)과 「절대 제외」(hard_exclude_keywords — 우선 낱말도 못 넘음) 칸을 둠
begin;
alter table public.bid_res_fields add column if not exists force_keywords text[] not null default '{}';
alter table public.bid_res_fields add column if not exists hard_exclude_keywords text[] not null default '{}';

insert into public.bid_res_fields (key, name, priority, codes, code_prefixes, keywords)
values ('ugsafety', '지하안전평가', 0, '{4735}', '{}', '{지하안전평가,지하안전영향평가}')
on conflict (key) do update set name = excluded.name, priority = excluded.priority, codes = excluded.codes, keywords = excluded.keywords, active = true;

update public.bid_res_fields set
  exclude_keywords = array(select k from unnest(exclude_keywords) k where k not in ('전시', '기계', '조경공사 감리')) || '{전시연출,전시물,전시제작,기계설비,기계공사}'::text[],
  force_keywords = '{조경공사,교통안전시설}'
where key = 'cm';

update public.bid_res_fields set
  force_keywords = '{외부환경,옹벽,스탠드,통학로,교내포장,외부포장,담장,교문,오염토양,토양정화,공원조성계획,기반조성}',
  hard_exclude_keywords = '{신축,증축,개축,건축설계}'
where key = 'design';

create or replace function public.bid_res_field_of(p_title text, p_codes text[])
returns jsonb language sql stable security definer set search_path = public as $f$
  with t as (select replace(coalesce(p_title, ''), ' ', '') s),
  f as (
    select key, priority,
      (select k from unnest(keywords) k, t where position(replace(k, ' ', '') in t.s) > 0 limit 1) kw,
      (select c from unnest(coalesce(p_codes, '{}')) c where c = any (codes) or exists (select 1 from unnest(code_prefixes) p where c like p || '%') limit 1) cd,
      (select k from unnest(exclude_keywords) k, t where position(replace(k, ' ', '') in t.s) > 0 limit 1) ex,
      (select k from unnest(force_keywords) k, t where position(replace(k, ' ', '') in t.s) > 0 limit 1) fk,
      (select k from unnest(hard_exclude_keywords) k, t where position(replace(k, ' ', '') in t.s) > 0 limit 1) hx
    from public.bid_res_fields where active
  ), hit as (select * from f where (kw is not null or cd is not null) and hx is null and (ex is null or fk is not null))
  select case when not exists (select 1 from hit) then jsonb_build_object('field', null, 'sub', '[]'::jsonb,
      'basis', (select '제외 낱말 「' || coalesce(hx, ex) || '」(' || key || ')' from f where (kw is not null or cd is not null) and coalesce(hx, ex) is not null order by priority limit 1))
    else (select jsonb_build_object(
      'field', p.key,
      'sub', coalesce((select jsonb_agg(h.key order by h.priority) from hit h where h.key <> p.key), '[]'::jsonb),
      'basis', case when p.kw is not null then '공고명 「' || p.kw || '」' else '업종 ' || p.cd end
               || case when p.ex is not null then ' · 우선 낱말 「' || p.fk || '」(제외 「' || p.ex || '」보다 먼저)' else '' end)
      from (select * from hit order by (kw is null), priority limit 1) p) end
$f$;

-- 공고 1건 추가: 고래 「부산」 투찰 R26BK01285862(석대천 친수공간 조성사업(2단계) 실시설계용역, 해운대구, 개찰 2026-01-29)
--   나라장터 API 에 참가제한지역이 없음(bidPrtcptLmtYn N · 참가가능지역 0줄) → 지역제한 목록 조회(prtcptLmtRgnCd=26)에 안 나옴.
--   지역 조건은 공고문에만 있는 것으로 보임. 목록 값은 2026-12-15 getBidPblancListInfoServc02(inqryDiv 2) 조회값.
insert into public.bid_res_notices (notice_no, notice_ord, title, org_name, demand_name, notice_at, open_at, contract_method, award_method, kind,
  presmpt_price, lwlt_rate, prdprc_method, tot_prdprc, drwt_prdprc, status, raw)
values ('R26BK01285862', '000', '석대천 친수공간 조성사업(2단계) 실시설계용역', '부산광역시 해운대구', '부산광역시 해운대구',
  '2026-01-21 09:58:10+09', '2026-01-29 11:00:00+09', '제한경쟁', '적격심사제-추정가격이 2억원 미만 1억원 이상인 P.Q비대상 기술용역의 평가기준', '등록공고',
  172727273, 87.745, '복수예가', 15, 4, 'listed',
  '{"added_by":"price-r2","reason":"API 참가제한지역 없음(bidPrtcptLmtYn N) — 고래 표 부산 투찰"}'::jsonb)
on conflict (notice_no) do nothing;

-- 분류 다시 매김(받은 결과는 그대로 — 분야 칸과 「다음에 받을지」 상태만)
with r as (select notice_no, public.bid_res_field_of(title, license_codes) f from public.bid_res_notices
           where status in ('listed', 'ready', 'other', 'done', 'wait_result', 'lic_wait'))
update public.bid_res_notices n set field = r.f->>'field', sub_fields = array(select jsonb_array_elements_text(r.f->'sub')),
  field_basis = coalesce(r.f->>'basis', case when n.license_codes is not null then '면허·공고명 해당 없음' else n.field_basis end),
  status = case
    when n.status = 'done' then 'done'
    when r.f->>'field' is not null and n.status = 'wait_result' then 'wait_result'
    when r.f->>'field' is not null then 'ready'
    when r.f->>'basis' like '제외 낱말%' then 'other'
    when n.license_codes is null and n.status in ('listed', 'ready', 'lic_wait') then 'lic_wait'
    else 'other' end
from r
where r.notice_no = n.notice_no
  and not (n.status = 'other' and n.field_basis = '공고명 기타 키워드' and r.f->>'field' is null)
  and (coalesce(n.field, '-') <> coalesce(r.f->>'field', '-') or n.status = 'listed'
       or (n.status in ('ready', 'wait_result') and r.f->>'field' is null));
commit;

-- 2-1(같은 날 이어서 MCP 로 적용 — 아래 각 update 뒤에 위 「분류 다시 매김」 문장을 그대로 다시 실행했다)
-- ① 우리 투찰 공고 47건 면허: bid-result probe 로 LicenseLimit02 조회(36건 성공 · 11건 오류 23 → 새벽 예약), 결과 표 backup.price_r2_lic_fetch_20261215
--    update public.bid_res_notices n set license_codes = f.codes, status = 'listed' from backup.price_r2_lic_fetch_20261215 f
--      where f.notice_no = n.notice_no and f.ok and n.status = 'lic_wait';  select public.bid_res_classify();
--    update public.bid_res_calls set n = n + 59 where day = (now() at time zone 'Asia/Seoul')::date and op = 'getBidPblancListInfoLicenseLimit02';
-- ② 면허로는 이미 설계(3588 · 3581 · 3583)인 같은 종류 공고를 면허 대기 중에도 설계로
update public.bid_res_fields set keywords = keywords || '{지반조사,지질조사,주차장수급,하수박스,도시관리계획,지구단위계획}'::text[] where key = 'design';
-- ③ 「건립」 제외 낱말이 「어린이병원 건립사업 지반조사」를 빼서
update public.bid_res_fields set force_keywords = force_keywords || '{지반조사}'::text[] where key = 'design';
-- ④ 「하수박스」가 「하수박스 준설공사 준설토 처리용역」을 잡아서(표본 검토)
update public.bid_res_fields set keywords = array_replace(keywords, '하수박스', '하수박스전수조사') where key = 'design';
