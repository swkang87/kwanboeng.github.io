-- 04_test.sql — 02 를 트랜잭션 안에서 적용 → 확인 → 03 왕복 → 마지막 예외로 전부 되돌림(결과는 예외 메시지)
-- 관리자 계정(auth_id 만 읽음) 흉내로 bid_list 를 불러 건수를 직접 센 값과 비교한다.
begin;
create temp table t_res (n serial, k text, v text) on commit drop;
select set_config('request.jwt.claims', json_build_object('sub', (select auth_id from public.users where role = 'admin' and auth_id is not null limit 1), 'role', 'authenticated')::text, true);
insert into t_res (k, v) select 'list0', public.bid_list('{}'::jsonb)->>'total';
insert into t_res (k, v) select 'cal0', md5(public.bid_calendar('{}'::jsonb)::text);
insert into t_res (k, v) select 'sum0', public.bid_summary()::text;
insert into t_res (k, v) select 'over_direct', count(*)::text from (
    select distinct on (coalesce(n.no_norm, n.source || n.notice_no)) n.*
      from public.bid_notices n
     where n.is_latest and (n.bid_close_at is null or n.bid_close_at >= now() or timezone('Asia/Seoul', n.open_at)::date = timezone('Asia/Seoul', now())::date)
     order by coalesce(n.no_norm, n.source || n.notice_no)) x
   where not x.canceled and coalesce(x.est_price, round(x.base_amount / 1.1)) > 500000000;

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

insert into t_res (k, v) select 'list_default', public.bid_list('{}'::jsonb)->>'total';
insert into t_res (k, v) select 'list_include', public.bid_list('{"price":"include"}'::jsonb)->>'total';
insert into t_res (k, v) select 'list_only', public.bid_list('{"price":"only"}'::jsonb)->>'total';
insert into t_res (k, v) select 'cal_include_same', (md5(public.bid_calendar('{"price":"include"}'::jsonb)::text) = (select v from t_res where k = 'cal0'))::text;
insert into t_res (k, v) select 'sum1', public.bid_summary()::text;
insert into t_res (k, v) select 'edge', (public.bid_price_shown(900000000, null, 'manual', 'x', 500000000) and not public.bid_price_shown(900000000, null, 'g2b', 'x-none', 500000000)
            and public.bid_price_shown(null, null, 'g2b', 'x', 500000000) and public.bid_price_shown(null, 550000000, 'g2b', 'x', 500000000)
            and not public.bid_price_shown(null, 551000000, 'g2b', 'x', 500000000) and public.bid_price_shown(900000000, null, 'g2b', 'x', null))::text;
update public.bid_settings set price_mode = 'include' where id = 1;
insert into t_res (k, v) select 'list_setting_include', public.bid_list('{}'::jsonb)->>'total';

do $do$ declare q record; begin
  for q in select def from backup.bid_price1_20261211 where kind = 'fn' loop execute q.def; end loop;
end $do$;
update public.bid_settings set price_mode = 'include' where id = 1;
drop function if exists public.bid_price_shown(numeric, numeric, text, text, numeric);

insert into t_res (k, v) select 'list_rb', public.bid_list('{}'::jsonb)->>'total';
insert into t_res (k, v) select 'cal_rb_same', (md5(public.bid_calendar('{}'::jsonb)::text) = (select v from t_res where k = 'cal0'))::text;
insert into t_res (k, v) select 'fn_left', count(*)::text from pg_proc where proname = 'bid_price_shown';
do $x$ begin raise exception 'TEST %', (select string_agg(k || '=' || v, ' | ' order by n) from t_res); end $x$;
