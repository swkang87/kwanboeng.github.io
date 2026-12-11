-- 02_apply.sql — 추정가격 상한(bid_settings.price_max, 지금 5억)을 넘는 공고 = 기본으로 목록·달력·오늘 요약에서 숨김, 거르기로 볼 수 있음 (2026-12-11)
-- 영향: bid_settings 에 칸 price_mode('exclude' 기본 · 'include' · 'only') · 함수 bid_price_shown(...) 새로 ·
--       bid_list · bid_calendar 에 인자 p->>'price'(없으면 설정값) + base 단계 조건 한 줄, bid_summary 에 조건 한 줄(정의 문자열 replace).
--       업무 데이터 행은 바꾸지 않음(삭제 없음). 수집은 그대로(상한을 넘는 공고도 받아 둠 — 「포함」「만」으로 볼 수 있게).
-- 금액 = 추정가격, 없으면 기초금액 ÷ 1.1(부가세 뺀 값). 금액을 모르면 「상한 이하」로 봄. 직접 등록(manual) · 검토 「참여」「검토 중」 공고는 늘 「상한 이하」 쪽.
begin;
alter table public.bid_settings add column if not exists price_mode text not null default 'exclude';
do $c$ begin
  if not exists (select 1 from pg_constraint where conname = 'bid_settings_price_mode_chk') then
    alter table public.bid_settings add constraint bid_settings_price_mode_chk check (price_mode in ('include', 'exclude', 'only'));
  end if;
end $c$;
comment on column public.bid_settings.price_mode is '추정가격 상한(price_max)을 넘는 공고의 목록 기본값: exclude = 빼기(기본) · include = 포함 · only = 넘는 것만';

create or replace function public.bid_price_shown(p_est numeric, p_base numeric, p_source text, p_no text, p_cap numeric) returns boolean
  language sql stable set search_path to 'public' as
$$ select p_cap is null or p_source = 'manual'
       or coalesce(p_est, round(p_base / 1.1)) is null
       or coalesce(p_est, round(p_base / 1.1)) <= p_cap
       or exists (select 1 from public.bid_reviews rq where rq.source = p_source and rq.notice_no = p_no and rq.status in ('join', 'reviewing')) $$;
comment on function public.bid_price_shown(numeric, numeric, text, text, numeric) is '추정가격(없으면 기초금액÷1.1)이 상한 이하이거나 모름 · 직접 등록 · 검토 참여/검토 중이면 true';
grant execute on function public.bid_price_shown(numeric, numeric, text, text, numeric) to authenticated, service_role;

do $do$
declare d text; nd text; f text;
  a1 text := E'  v_now timestamptz := now();\n';
  b1 text := E'  v_now timestamptz := now();\n  v_pcap numeric := (select s.price_max from public.bid_settings s where s.id = 1);\n  v_pm text := coalesce(nullif(p->>''price'', ''''), (select s.price_mode from public.bid_settings s where s.id = 1), ''include'');\n';
  a2 text := E'     where n.is_latest\n';
  b2 text := E'     where n.is_latest\n       and (v_pm = ''include'' or public.bid_price_shown(n.est_price, n.base_amount, n.source, n.notice_no, v_pcap) = (v_pm <> ''only''))\n';
begin
  foreach f in array array['public.bid_list(jsonb)', 'public.bid_calendar(jsonb)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('bid_price_shown' in d) > 0 then continue; end if;
    if (length(d) - length(replace(d, a1, ''))) <> length(a1) or (length(d) - length(replace(d, a2, ''))) <> length(a2) then
      raise exception '바꿀 자리가 하나가 아님: %', f;
    end if;
    execute replace(replace(d, a1, b1), a2, b2);
  end loop;
  d := pg_get_functiondef('public.bid_summary(text)'::regprocedure);
  if position('bid_price_shown' in d) = 0 then
    nd := replace(d, 'where n.is_latest and ', 'where n.is_latest and public.bid_price_shown(n.est_price, n.base_amount, n.source, n.notice_no, (select case when s.price_mode = ''exclude'' then s.price_max end from public.bid_settings s where s.id = 1)) and ');
    if nd = d then raise exception '바꿀 자리를 찾지 못함: bid_summary'; end if;
    execute nd;
  end if;
end $do$;
commit;
