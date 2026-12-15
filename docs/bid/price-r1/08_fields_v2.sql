-- 입찰관리 price-r1 — 분야 규칙 2판(50건 표본 검토 뒤, 2026-12-15)
-- 바뀐 점: ① 「감리」·「설계」 키워드가 학교 건축·전기·정보통신·소방 공사 감리/설계(건축사·전문감리 시장)까지 잡던 것 → 분야별 제외 낱말
--          ② 설계 업종 = 35xx 전체 → 지시서의 엔지니어링 분야 코드만(교통·구조·도로·도시계획·상하수도·수자원·조경·토질지질·항만·수질 + 건설엔지니어링 종합·일반·설계)
--          ③ 안전점검 업종에 안전진단전문기관(교량터널·항만·수리·종합) 추가 · 측량에 엔지니어링(측량·지적)
-- 영향 범위: 이번 작업의 표 bid_res_fields(4줄) · bid_res_notices(분류 칸만). 다른 표는 바꾸지 않음.
begin;
alter table public.bid_res_fields add column if not exists exclude_keywords text[] not null default '{}';
update public.bid_res_fields set codes = '{4969}',
  exclude_keywords = '{전기,정보통신,소방,기계,건축,급식,창호,화장실,리모델링,증축,개축,교사,체육관,냉난방,석면,기타공사,방수,도장,강당,기숙사,교실,유치원,초등,중학,고등,학교,인테리어,조경공사 감리}'
  where key = 'cm';
update public.bid_res_fields set codes = '{4966,4967,4968,3578,3579,3581,3582,3583,3584,3585,3586,3587,3588,3593}', code_prefixes = '{}',
  exclude_keywords = '{전기,정보통신,소방,기계,건축,급식,창호,화장실,리모델링,증축,개축,교사,체육관,냉난방,석면,기타공사,방수,방화,강당,기숙사,교실,유치원,초등,중학,고등,학교,인테리어,위탁점검,위탁관리,측정기,모니터링}'
  where key = 'design';
update public.bid_res_fields set codes = '{6208,1395,1396,1398,4963}', exclude_keywords = '{승강기,전기안전,가스안전,소방}' where key = 'safety';
update public.bid_res_fields set codes = '{5021,5022,5023,5024,5025,5026,5027,5028,5029,5030,5031,3589}', exclude_keywords = '{}' where key = 'survey';

create or replace function public.bid_res_field_of(p_title text, p_codes text[])
returns jsonb language sql stable security definer set search_path = public as $f$
  with t as (select replace(coalesce(p_title, ''), ' ', '') s),
  f as (
    select key, priority,
      (select k from unnest(keywords) k, t where position(replace(k, ' ', '') in t.s) > 0 limit 1) kw,
      (select c from unnest(coalesce(p_codes, '{}')) c where c = any (codes) or exists (select 1 from unnest(code_prefixes) p where c like p || '%') limit 1) cd,
      (select k from unnest(exclude_keywords) k, t where position(replace(k, ' ', '') in t.s) > 0 limit 1) ex
    from public.bid_res_fields where active
  ), hit as (select * from f where (kw is not null or cd is not null) and ex is null)
  select case when not exists (select 1 from hit) then jsonb_build_object('field', null, 'sub', '[]'::jsonb,
      'basis', (select '제외 낱말 「' || ex || '」(' || key || ')' from f where (kw is not null or cd is not null) and ex is not null order by priority limit 1))
    else (select jsonb_build_object(
      'field', p.key,
      'sub', coalesce((select jsonb_agg(h.key order by h.priority) from hit h where h.key <> p.key), '[]'::jsonb),
      'basis', case when p.kw is not null then '공고명 「' || p.kw || '」' else '업종 ' || p.cd end)
      from (select * from hit order by (kw is null), priority limit 1) p) end
$f$;

-- 분류 함수: 제외 낱말에 걸리면 면허를 묻지 않고 「기타」
create or replace function public.bid_res_classify()
returns jsonb language plpgsql security definer set search_path = public as $f$
declare r record; f jsonb; sk text[]; n_ready int := 0; n_other int := 0; n_wait int := 0;
begin
  select skip_keywords into sk from public.bid_res_settings where id = 1;
  for r in select notice_no, title, license_codes from public.bid_res_notices where status = 'listed' loop
    f := public.bid_res_field_of(r.title, r.license_codes);
    if f->>'field' is not null then
      update public.bid_res_notices set field = f->>'field', sub_fields = array(select jsonb_array_elements_text(f->'sub')), field_basis = f->>'basis', status = 'ready' where notice_no = r.notice_no;
      n_ready := n_ready + 1;
    elsif f->>'basis' like '제외 낱말%' then
      update public.bid_res_notices set field = null, field_basis = f->>'basis', status = 'other' where notice_no = r.notice_no; n_other := n_other + 1;
    elsif r.license_codes is not null then
      update public.bid_res_notices set field = null, field_basis = '면허·공고명 해당 없음', status = 'other' where notice_no = r.notice_no; n_other := n_other + 1;
    elsif exists (select 1 from unnest(coalesce(sk, '{}')) k where position(replace(k, ' ', '') in replace(coalesce(r.title, ''), ' ', '')) > 0) then
      update public.bid_res_notices set field = null, field_basis = '공고명 기타 키워드', status = 'other' where notice_no = r.notice_no; n_other := n_other + 1;
    else
      update public.bid_res_notices set status = 'lic_wait' where notice_no = r.notice_no; n_wait := n_wait + 1;
    end if;
  end loop;
  return jsonb_build_object('ready', n_ready, 'other', n_other, 'lic_wait', n_wait);
end $f$;

-- 이미 분류한 줄 다시 매김(받은 결과는 그대로 — 분야 칸만)
update public.bid_res_notices n set field = r.f->>'field', sub_fields = array(select jsonb_array_elements_text(r.f->'sub')),
  field_basis = coalesce(r.f->>'basis', case when n.license_codes is not null then '면허·공고명 해당 없음' else n.field_basis end),
  status = case
    when n.status in ('done', 'nobid', 'error', 'wait_result') then n.status
    when r.f->>'field' is not null then 'ready'
    when r.f->>'basis' like '제외 낱말%' then 'other'
    when n.license_codes is null and n.status in ('ready', 'lic_wait') then 'lic_wait'
    else 'other' end
from (select notice_no, public.bid_res_field_of(title, license_codes) f from public.bid_res_notices where status in ('ready', 'other', 'done', 'wait_result', 'lic_wait')) r
where r.notice_no = n.notice_no
  and not (n.status = 'other' and n.field_basis = '공고명 기타 키워드' and r.f->>'field' is null);
commit;

-- 2-1판(같은 날, 다시 본 뒤): 안전점검 업종에서 4963(안전진단 종합 — 학교 내진성능평가 60건이 걸림) 뺌 · 감리 제외에 IT·정보시스템·전시 · 측량 제외에 임차·기록물·디지털화·선박
begin;
update public.bid_res_fields set codes = '{6208,1395,1396,1398}' where key = 'safety';
update public.bid_res_fields set exclude_keywords = exclude_keywords || '{IT,정보시스템,전시,감리원 모집}'::text[] where key = 'cm';
update public.bid_res_fields set exclude_keywords = exclude_keywords || '{임차,기록물,디지털화,선박}'::text[] where key = 'survey';
update public.bid_res_notices n set field = r.f->>'field', sub_fields = array(select jsonb_array_elements_text(r.f->'sub')),
  field_basis = coalesce(r.f->>'basis', case when n.license_codes is not null then '면허·공고명 해당 없음' else n.field_basis end),
  status = case
    when n.status in ('done', 'nobid', 'error') then n.status
    when r.f->>'field' is not null and n.status = 'wait_result' then 'wait_result'
    when r.f->>'field' is not null then 'ready'
    when r.f->>'basis' like '제외 낱말%' then 'other'
    when n.license_codes is null and n.status in ('ready', 'lic_wait') then 'lic_wait'
    else 'other' end
from (select notice_no, public.bid_res_field_of(title, license_codes) f from public.bid_res_notices where status in ('ready', 'other', 'done', 'wait_result', 'lic_wait')) r
where r.notice_no = n.notice_no
  and not (n.status = 'other' and n.field_basis = '공고명 기타 키워드' and r.f->>'field' is null);
commit;

-- 2-2(같은 날, 용량): 분야 밖·유찰 공고의 목록 원문(raw) 칸 비우기(연구에 안 씀, 줄은 남김) + 분류 함수가 「기타」로 정할 때 raw 를 비움
--   (함수 본문은 위 bid_res_classify 와 같고, 「기타」 세 갈래의 update 에 raw = null 만 더함 — 02 적용 뒤 MCP 로 같은 날 적용)
update public.bid_res_notices set raw = null where status in ('other', 'nobid') and raw is not null;

-- 3판(같은 날, 분야 안 공고 50건 표본 다시 검토 뒤 — 약 19/50 이 우리 시장 밖이었음): 누수탐사 · 공기질 정기점검 · 전력·전기설비 안전진단 ·
--   전차선로·송배전 설계/감리 · 통신 감리 · 숲가꾸기 감리 · 정책형 기본계획(인구·인권·관광·커피산업 …) · 건립 타당성 · 기록 DB구축
--   ① 안전점검 키워드에서 「정기점검」 뺌 ② 측량 키워드에서 「탐사」 → 「GPR」(우리가 투찰한 GPR 탐사는 남김) ③ 분야별 제외 낱말 추가
--   우리가 투찰한 공고는 하나도 빠지지 않음을 적용 전에 확인(rollback 시험). 분류 칸만 바뀌고 받은 결과·투찰 줄은 그대로.
begin;
update public.bid_res_fields set keywords = '{안전점검,정밀점검,정밀안전진단,안전진단,긴급점검}', exclude_keywords = '{승강기,전기,가스,소방,전력,공기질,정보통신,기계설비,kV}' where key = 'safety';
update public.bid_res_fields set keywords = '{측량,UIS,DB구축,지하시설물,도면,GPR}', exclude_keywords = exclude_keywords || '{누수,기록,문서}'::text[] where key = 'survey';
update public.bid_res_fields set exclude_keywords = exclude_keywords || '{전력,송전,배전,선로,레이더,무대,통신,인구,정책,인권,법인,활성화,육성,디자인,관광,탄소,외국인,문화,여가,축구,기념관,건립,체육센터,커피,산업}'::text[] where key = 'design';
update public.bid_res_fields set exclude_keywords = exclude_keywords || '{숲가꾸기,산림,전력,송전,배전,선로,통신}'::text[] where key = 'cm';
with r as (select notice_no, public.bid_res_field_of(title, license_codes) f from public.bid_res_notices where status in ('ready', 'other', 'done', 'wait_result', 'lic_wait'))
update public.bid_res_notices n set field = r.f->>'field', sub_fields = array(select jsonb_array_elements_text(r.f->'sub')),
  field_basis = coalesce(r.f->>'basis', case when n.license_codes is not null then '면허·공고명 해당 없음' else n.field_basis end),
  status = case
    when n.status in ('done', 'nobid', 'error') then n.status
    when r.f->>'field' is not null and n.status = 'wait_result' then 'wait_result'
    when r.f->>'field' is not null then 'ready'
    when r.f->>'basis' like '제외 낱말%' then 'other'
    when n.license_codes is null and n.status in ('ready', 'lic_wait') then 'lic_wait'
    else 'other' end
from r
where r.notice_no = n.notice_no
  and not (n.status = 'other' and n.field_basis = '공고명 기타 키워드' and r.f->>'field' is null)
  and (coalesce(n.field,'-') <> coalesce(r.f->>'field','-') or n.status = 'ready' and r.f->>'field' is null);
commit;
-- 결과(2026-12-15): other 100 · lic_wait 37 · done 56(분야 칸만 비움 → 분석에서 빠짐)

-- 3-1판(같은 날, 3판 표본 50건 다시 보고): 「배출시설계폐기물」(「시설계」 안에 「설계」) · 건축 신축 설계 · 조선 설계 · 컨설팅 · 아동친화 기본계획
--   「병원」·「도서관」은 우리가 투찰한 상수도관·외부환경 설계가 걸려 넣지 않음(병상·파출소·경찰서만)
begin;
update public.bid_res_fields set exclude_keywords = exclude_keywords || '{신축,폐기물,철의장,조선,컨설팅,아동,병상,파출소,경찰서}'::text[] where key = 'design';
with r as (select notice_no, public.bid_res_field_of(title, license_codes) f from public.bid_res_notices where status in ('ready','done','wait_result') and field = 'design')
update public.bid_res_notices n set field = null, sub_fields = '{}', field_basis = r.f->>'basis',
   status = case when n.status = 'done' then 'done' when n.license_codes is null then 'lic_wait' else 'other' end
from r where r.notice_no = n.notice_no and r.f->>'field' is null;
commit;
-- 결과: done 2 · lic_wait 14 (우리가 투찰한 공고 0)
