-- 02_apply.sql — 추정가격 상한(bid_settings.price_max)을 넘는 공고 = 기본으로 목록·달력·오늘 요약에서 숨김 (2026-12-11)
-- 영향: bid_settings 에 칸 price_skip_over(기본 true) · 함수 bid_price_cap() · bid_price_shown(...) 새로 ·
--       bid_list · bid_calendar · bid_summary 의 base 단계에 조건 한 줄(정의 문자열 replace). 업무 데이터 행은 바꾸지 않음(삭제 없음).
-- 금액 = 추정가격, 없으면 기초금액 ÷ 1.1(부가세 뺀 값). 금액을 모르면 보임. 직접 등록(manual) · 검토 「참여」「검토 중」 공고는 늘 보임.
-- 수집 쪽(Edge Function bid-collect)은 상한을 넘는 **새** 공고를 저장하지 않음(이미 있는 공고는 계속 갱신).
begin;
alter table public.bid_settings add column if not exists price_skip_over boolean not null default true;
comment on column public.bid_settings.price_skip_over is '추정가격 상한(price_max)을 넘는 공고: true = 새로 수집하지 않고 목록·달력에서 숨김, false = 예전처럼 배지만';

create or replace function public.bid_price_cap() returns numeric
  language sql stable set search_path to 'public' as
$$ select case when s.price_skip_over then s.price_max end from public.bid_settings s where s.id = 1 $$;

create or replace function public.bid_price_shown(p_est numeric, p_base numeric, p_source text, p_no text, p_cap numeric) returns boolean
  language sql stable set search_path to 'public' as
$$ select p_cap is null or p_source = 'manual'
       or coalesce(p_est, round(p_base / 1.1)) is null
       or coalesce(p_est, round(p_base / 1.1)) <= p_cap
       or exists (select 1 from public.bid_reviews rq where rq.source = p_source and rq.notice_no = p_no and rq.status in ('join', 'reviewing')) $$;

grant execute on function public.bid_price_cap() to authenticated, service_role;
grant execute on function public.bid_price_shown(numeric, numeric, text, text, numeric) to authenticated, service_role;

do $do$
declare d text; nd text; f text;
begin
  foreach f in array array['public.bid_list(jsonb)', 'public.bid_calendar(jsonb)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('bid_price_shown' in d) > 0 then continue; end if;
    nd := replace(d, E'  v_now timestamptz := now();\n', E'  v_now timestamptz := now();\n  v_pmax numeric := public.bid_price_cap();\n');
    nd := replace(nd, E'     where n.is_latest\n', E'     where n.is_latest\n       and public.bid_price_shown(n.est_price, n.base_amount, n.source, n.notice_no, v_pmax)\n');
    if nd = d or (length(nd) - length(d)) <> (length(E'  v_pmax numeric := public.bid_price_cap();\n') + length(E'       and public.bid_price_shown(n.est_price, n.base_amount, n.source, n.notice_no, v_pmax)\n')) then
      raise exception '바꿀 자리를 찾지 못함: %', f;
    end if;
    execute nd;
  end loop;
  d := pg_get_functiondef('public.bid_summary(text)'::regprocedure);
  if position('bid_price_shown' in d) = 0 then
    nd := replace(d, 'where n.is_latest and ', 'where n.is_latest and public.bid_price_shown(n.est_price, n.base_amount, n.source, n.notice_no, public.bid_price_cap()) and ');
    if nd = d then raise exception '바꿀 자리를 찾지 못함: bid_summary'; end if;
    execute nd;
  end if;
end $do$;
commit;
