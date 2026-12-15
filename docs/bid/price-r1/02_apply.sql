-- 입찰관리 price-r1 — 부산(법인 지역) 지역제한 공고 개찰결과 수집(연구용) · 적용
-- 영향 범위(새로 만드는 것만 — 기존 표·함수·예약은 바꾸지 않음):
--   새 표 bid_res_settings(1행) · bid_res_fields(분야 규칙 4행) · bid_res_notices · bid_res_prices · bid_res_bids · bid_res_calls · bid_res_logs
--   새 함수 bid_res_cron_tick() · bid_res_field_of(제목, 면허코드) · 새 예약 'bid-result'(01:00~05:55 KST 5분마다)
--   보기 = has_perm('bid'), 쓰기 = Edge Function bid-result(service_role)만. 삭제 정책 없음.
--   회사 값은 데이터: 법인 지역 = bid_entities.regions, 사업자번호 = app_settings.g2b.biz_no(처음 값 복사), 분야 규칙 = bid_res_fields.
begin;

create table if not exists public.bid_res_settings (
  id smallint primary key default 1 check (id = 1),
  region_name text not null,                         -- 수집할 지역제한(법인 지역 이름)
  region_code text not null,                         -- 나라장터 참가제한지역코드(prtcptLmtRgnCd)
  our_biz_nos text[] not null default '{}',          -- 「우리」 표시용 사업자번호(숫자만)
  daily_limit int not null default 1000,             -- 공공데이터포털 오퍼레이션별 하루 호출 한도(개발계정 기본값 — 실제 한도로 고칠 것)
  use_pct int not null default 70 check (use_pct between 1 and 100),
  months_back int not null default 36,
  skip_keywords text[] not null default '{}',        -- 제목에 있으면 면허를 묻지 않고 「기타」(호출 아끼기)
  backfill_from date,                                -- 과거 받기 커서(이 날짜 이전 주를 다음에 받음)
  backfill_done boolean not null default false,
  daily_from date,                                   -- 매일 받기 커서
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
create table if not exists public.bid_res_fields (
  key text primary key,                              -- cm · design · survey · safety
  name text not null,
  priority int not null,                             -- 여러 분야에 걸리면 숫자가 작은 쪽이 주 분야
  codes text[] not null default '{}',                -- 업종코드
  code_prefixes text[] not null default '{}',        -- 업종코드 앞자리(예: 35 = 엔지니어링)
  keywords text[] not null default '{}',             -- 공고명 키워드
  active boolean not null default true
);
create table if not exists public.bid_res_notices (
  notice_no text primary key,
  notice_ord text not null default '000',
  title text, org_name text, demand_name text,
  notice_at timestamptz, open_at timestamptz,
  contract_method text, award_method text, kind text,
  presmpt_price bigint, lwlt_rate numeric, prdprc_method text, tot_prdprc int, drwt_prdprc int,
  field text, sub_fields text[] not null default '{}', field_basis text,
  license_codes text[], regions text[], region_kind text,           -- 단독 · 묶음
  status text not null default 'listed',             -- listed · lic_wait · ready · done · wait_result · other · nobid · error
  tries int not null default 0, last_error text,
  base_amount bigint, plan_price bigint, actual_rate numeric, range_lo numeric, range_hi numeric,
  bidders int, winner_bizno text, winner_name text, winner_amount bigint,
  first_bizno text, first_dropped boolean, has_ours boolean not null default false,
  raw jsonb, listed_at timestamptz not null default now(), fetched_at timestamptz
);
create index if not exists bid_res_notices_status on public.bid_res_notices(status, open_at desc);
create index if not exists bid_res_notices_field on public.bid_res_notices(field) where field is not null;
create table if not exists public.bid_res_prices (
  notice_no text not null references public.bid_res_notices(notice_no),
  sno int not null, price bigint, drawn boolean, draw_count int,
  primary key (notice_no, sno)
);
create table if not exists public.bid_res_bids (
  notice_no text not null references public.bid_res_notices(notice_no),
  rbid_no text not null default '000',
  bizno text not null, name text, rank int, amount bigint, bidprc_rate numeric,
  bid_rate numeric,                                  -- 투찰 사정률(%) = 투찰금액 ÷ (기초금액 × 하한율)
  below_floor boolean, rmrk text, bid_at timestamptz, is_ours boolean not null default false,
  primary key (notice_no, rbid_no, bizno)
);
create index if not exists bid_res_bids_bizno on public.bid_res_bids(bizno);
create table if not exists public.bid_res_calls (
  day date not null, op text not null, n int not null default 0,
  primary key (day, op)
);
create table if not exists public.bid_res_logs (
  id bigserial primary key, at timestamptz not null default now(), trigger text, result jsonb
);

-- RLS: 보기 = 입찰관리 권한, 쓰기 = 함수(service_role)만
do $r$ declare t text; begin
  foreach t in array array['bid_res_settings','bid_res_fields','bid_res_notices','bid_res_prices','bid_res_bids','bid_res_calls','bid_res_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.has_perm(''bid'')))', t || '_select', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $r$;

-- 처음 값(회사 값은 다른 표에서 복사)
insert into public.bid_res_settings (id, region_name, region_code, our_biz_nos, skip_keywords, backfill_from)
select 1, (select regions[1] from public.bid_entities where active order by name limit 1), '26',
       array_remove(array[regexp_replace(coalesce((select g2b->>'biz_no' from public.app_settings limit 1), ''), '[^0-9]', '', 'g')], ''),
       array['청소','폐기물','위탁운영','위탁관리','급식','경비','방역','소독','행사','축제','교육','홍보','인쇄','보험','임차','렌탈','유지보수','유지관리용역','운영대행','청원경찰','세탁','수거','운반','처리용역','시설관리','콜센터','번역','통역','여행','공연','강사','상담','연수','컨설팅','감사','회계','법률','차량','수송','배송','조경관리','제초','전지','정화조','저수조','승강기','소방시설 점검','전기안전','가스안전','CCTV'],
       (now() at time zone 'Asia/Seoul')::date
on conflict (id) do nothing;
-- ※ region_code '26' = 나라장터 참가제한지역코드 「부산」(2026-12-15 조회로 확인). 법인 지역이 바뀌면 이 칸도 고칠 것.

insert into public.bid_res_fields (key, name, priority, codes, code_prefixes, keywords) values
 ('safety', '안전점검', 1, '{6208}', '{}', '{안전점검,정밀점검,정밀안전진단,안전진단,정기점검,긴급점검}'),
 ('cm',     '건설사업관리(감리)', 2, '{4969}', '{}', '{건설사업관리,감리,감독권한대행,감독 권한대행}'),
 ('design', '설계', 3, '{4968}', '{35}', '{설계,기본계획,타당성}'),
 ('survey', '측량', 4, '{5021,5022,5023,5024,5025,5026,5027,5028,5029,5030,5031}', '{}', '{측량,UIS,DB구축,지하시설물,탐사,도면}')
on conflict (key) do nothing;

-- 분야 판정: 공고명 키워드 우선(우선순위 순) → 면허 코드. 돌려줌 = {field, sub, basis}
create or replace function public.bid_res_field_of(p_title text, p_codes text[])
returns jsonb language sql stable security definer set search_path = public as $f$
  with f as (
    select key, priority,
      (select k from unnest(keywords) k where position(replace(k, ' ', '') in replace(coalesce(p_title, ''), ' ', '')) > 0 limit 1) kw,
      (select c from unnest(coalesce(p_codes, '{}')) c where c = any (codes) or exists (select 1 from unnest(code_prefixes) p where c like p || '%') limit 1) cd
    from public.bid_res_fields where active
  ), hit as (select * from f where kw is not null or cd is not null)
  select case when not exists (select 1 from hit) then jsonb_build_object('field', null, 'sub', '[]'::jsonb, 'basis', null)
    else (select jsonb_build_object(
      'field', p.key,
      'sub', coalesce((select jsonb_agg(h.key order by h.priority) from hit h where h.key <> p.key), '[]'::jsonb),
      'basis', case when p.kw is not null then '공고명 「' || p.kw || '」' else '업종 ' || p.cd end)
      from (select * from hit order by (kw is null), priority limit 1) p) end
$f$;
revoke all on function public.bid_res_field_of(text, text[]) from public, anon;
grant execute on function public.bid_res_field_of(text, text[]) to authenticated, service_role;

-- 분류(status listed 인 줄): 분야가 나오면 ready · 면허를 이미 받았는데 분야 없음 = other · 제목이 「기타」 키워드면 other · 그 밖 lic_wait(면허를 물어봄)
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
revoke all on function public.bid_res_classify() from public, anon, authenticated;

-- 공고 하나의 계산 칸 채우기(기초금액·예정가격·사정률·예가 범위·참여 수·1순위·우리·투찰 사정률·하한 미달)
create or replace function public.bid_res_finish(p_no text)
returns void language plpgsql security definer set search_path = public as $f$
declare n record; lr numeric; b bigint; p bigint; rb text;
begin
  select * into n from public.bid_res_notices where notice_no = p_no;
  b := n.base_amount; p := n.plan_price; lr := n.lwlt_rate;
  select max(rbid_no) into rb from public.bid_res_bids where notice_no = p_no;
  update public.bid_res_bids x set
    bid_rate = case when b > 0 and lr > 0 then round(x.amount::numeric / (b * lr / 100) * 100, 4) end,
    below_floor = case when p > 0 and lr > 0 then x.amount < p * lr / 100 end,
    is_ours = x.bizno = any (coalesce((select our_biz_nos from public.bid_res_settings where id = 1), '{}'))
  where x.notice_no = p_no;
  update public.bid_res_notices set
    actual_rate = case when b > 0 and p > 0 then round(p::numeric / b * 100, 4) end,
    range_lo = (select round(min(price::numeric / b * 100), 3) from public.bid_res_prices where notice_no = p_no and b > 0),
    range_hi = (select round(max(price::numeric / b * 100), 3) from public.bid_res_prices where notice_no = p_no and b > 0),
    bidders = (select count(*) from public.bid_res_bids where notice_no = p_no and rbid_no = rb),
    first_bizno = (select bizno from public.bid_res_bids where notice_no = p_no and rbid_no = rb and rank = 1 limit 1),
    has_ours = exists (select 1 from public.bid_res_bids where notice_no = p_no and is_ours)
  where notice_no = p_no;
  update public.bid_res_notices set first_dropped = case when winner_bizno is not null and first_bizno is not null then winner_bizno <> first_bizno end
  where notice_no = p_no;
end $f$;
revoke all on function public.bid_res_finish(text) from public, anon, authenticated;

-- 예약에서 부르는 함수(bid_cron_tick 과 같은 모양 — 주소는 bid_collect_url 의 함수 이름만 바꿈)
create or replace function public.bid_res_cron_tick()
returns bigint language plpgsql security definer set search_path = public as $f$
declare u text; t text; rid bigint;
begin
  if not coalesce((select enabled from public.bid_res_settings where id = 1), false) then return null; end if;
  select replace(decrypted_secret, '/bid-collect', '/bid-result') into u from vault.decrypted_secrets where name = 'bid_collect_url';
  select decrypted_secret into t from vault.decrypted_secrets where name = 'bid_hook_token';
  if u is null or t is null then return null; end if;
  select net.http_post(url := u, body := jsonb_build_object('action', 'tick'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-token', t), timeout_milliseconds := 150000) into rid;
  return rid;
end $f$;
revoke all on function public.bid_res_cron_tick() from public, anon, authenticated;

select cron.schedule('bid-result', '*/5 16-20 * * *', 'select public.bid_res_cron_tick()');

commit;
