-- 02_apply.sql — 입찰관리 공고 탭을 「법인 지역(부산) 공고 / 전국 공고」로 나누기 + 전국 공고 추천 점수 (2026-12-14)
-- 영향:
--   · 새 표 bid_notice_rank(공고마다 지역 구분 scope · 구분 이름 scope_kind · 추천 점수 score · 등급 level · 근거 note) — 판정 때 함수가 채움(쓰기는 함수만, 보기 = bid 권한)
--   · bid_settings 칸 추가: national_min_price(전국 공고 최소 금액) · strong_high/strong_mid(강점 분야 키워드) · strong_licenses(강점 면허 코드)
--       · distance_tiers(거리 단계 — 가까움/중간) · resident_keywords(상주 감리류 — 거리 ×2) · rec_price_lo(금액 적정 아래 끝) · rec_level_high/mid(별 기준) · tab_defaults(탭별 거르기 기본값)
--   · 함수 새로: bid_min_shown(최소 금액 거르기) · bid_rank_notice(지역 구분·점수 계산 — 「부산 추정」 배지도 붙임)
--   · bid_judge_notice 맨 끝에 bid_rank_notice 부르기 한 줄 · bid_list/bid_calendar 에 인자 tab · min (+ bid_list sort, 행마다 rank) · bid_summary 에 local · national_rec 숫자
--   · 업무 데이터 행은 바꾸지 않음(삭제 없음). 판정(verdict)은 바뀌지 않음 — 「부산 추정」 배지만 더해짐.
-- 화이트라벨: 법인 지역은 bid_entities.regions, 거리·강점 값은 bid_settings — 함수 안에 시도 이름·회사 값 없음.
begin;

-- ── 설정 칸 ───────────────────────────────────────────────────────────────
alter table public.bid_settings
  add column if not exists national_min_price bigint default 30000000,
  add column if not exists strong_high text[] not null default '{}',
  add column if not exists strong_mid text[] not null default '{}',
  add column if not exists strong_licenses text[] not null default '{}',
  add column if not exists distance_tiers jsonb not null default '{"near":[],"mid":[]}'::jsonb,
  add column if not exists resident_keywords text[] not null default '{}',
  add column if not exists rec_price_lo bigint,
  add column if not exists rec_level_high int not null default 6,
  add column if not exists rec_level_mid int not null default 3,
  add column if not exists tab_defaults jsonb not null default '{}'::jsonb;
comment on column public.bid_settings.national_min_price is '전국 공고 탭: 추정가격(없으면 기초금액÷1.1)이 이 값 미만이면 기본으로 뺌(금액 모름·직접 등록·검토 참여/검토 중은 늘 보임). 비우면 거르지 않음';
comment on column public.bid_settings.strong_high is '추천 점수 — 강점 분야(높음) 키워드: 공고명·면허 이름에 있으면 +4';
comment on column public.bid_settings.strong_mid is '추천 점수 — 강점 분야(보통) 키워드: +2';
comment on column public.bid_settings.strong_licenses is '추천 점수 — 이 면허 코드가 판정에서 일치하면 강점(높음)';
comment on column public.bid_settings.distance_tiers is '추천 점수 — 거리 단계 {"near":[시도…],"mid":[시도…]}: 법인 지역 +3 · 가까움 +2 · 중간 +1 · 그 밖 −1 · 모름 0';
comment on column public.bid_settings.resident_keywords is '추천 점수 — 공고명에 있으면(상주 감리·건설사업관리 등) 거리 점수 ×2';
comment on column public.bid_settings.rec_price_lo is '추천 점수 — 금액 적정(+1): 추정가격이 이 값 이상이고 추정가격 최대 이하';
comment on column public.bid_settings.tab_defaults is '공고 탭 거르기 기본값 {"local":{verdicts,pq,price,min,sort},"national":{…}} — 화면이 씀';

update public.bid_settings set
  national_min_price = coalesce(national_min_price, 30000000),
  strong_high = case when strong_high = '{}' then array['지반조사','토질조사','지질조사','지하안전','지하안전평가','소규모 지하안전','착공후지하안전조사','지반','토질'] else strong_high end,
  strong_mid = case when strong_mid = '{}' then array['실시설계','기본설계','설계','건설사업관리','감독권한대행','감리','측량','정밀안전점검','안전점검','개발행위'] else strong_mid end,
  strong_licenses = case when strong_licenses = '{}' then array['3588','4735'] else strong_licenses end,
  distance_tiers = case when distance_tiers = '{"near":[],"mid":[]}'::jsonb then '{"near":["경남","울산"],"mid":["경북","대구","전남"]}'::jsonb else distance_tiers end,
  resident_keywords = case when resident_keywords = '{}' then array['상주','감리','건설사업관리','감독권한대행'] else resident_keywords end,
  rec_price_lo = coalesce(rec_price_lo, 50000000),
  tab_defaults = case when tab_defaults = '{}'::jsonb then
    '{"local":{"verdicts":"active","pq":"include","price":"include","min":"include","sort":"date"},"national":{"verdicts":"active","pq":"exclude","price":"exclude","min":"exclude","sort":"rec"}}'::jsonb
    else tab_defaults end
 where id = 1;

-- ── 지역 구분 · 추천 점수 표 ─────────────────────────────────────────────────
create table if not exists public.bid_notice_rank (
  notice_id uuid primary key references public.bid_notices(id) on delete cascade,
  scope text not null check (scope in ('local', 'national', 'other')),
  scope_kind text,
  regions text[],
  score int not null default 0,
  level text check (level in ('high', 'mid', 'low')),
  note text,
  updated_at timestamptz not null default now()
);
comment on table public.bid_notice_rank is '입찰 공고 지역 구분(local = 법인 지역 제한 · 추정 / national = 전국 · 지역 모름 / other = 다른 시도만) + 전국 공고 추천 점수. bid_rank_notice 가 판정 때 채움';
create index if not exists bid_notice_rank_scope_idx on public.bid_notice_rank (scope);
alter table public.bid_notice_rank enable row level security;
drop policy if exists bid_notice_rank_select on public.bid_notice_rank;
create policy bid_notice_rank_select on public.bid_notice_rank for select to authenticated using ((select public.has_perm('bid')));
revoke all on public.bid_notice_rank from anon, authenticated;
grant select on public.bid_notice_rank to authenticated;
grant all on public.bid_notice_rank to service_role;

-- ── 최소 금액 거르기 ───────────────────────────────────────────────────────
create or replace function public.bid_min_shown(p_est numeric, p_base numeric, p_source text, p_no text, p_min numeric) returns boolean
  language sql stable set search_path to 'public' as
$$ select p_min is null or p_source = 'manual'
       or coalesce(p_est, round(p_base / 1.1)) is null
       or coalesce(p_est, round(p_base / 1.1)) >= p_min
       or exists (select 1 from public.bid_reviews rq where rq.source = p_source and rq.notice_no = p_no and rq.status in ('join', 'reviewing')) $$;
comment on function public.bid_min_shown(numeric, numeric, text, text, numeric) is '추정가격(없으면 기초금액÷1.1)이 최소 금액 이상이거나 모름 · 직접 등록 · 검토 참여/검토 중이면 true';
grant execute on function public.bid_min_shown(numeric, numeric, text, text, numeric) to authenticated, service_role;

-- ── 지역 구분 · 추천 점수 계산 ───────────────────────────────────────────────
create or replace function public.bid_rank_notice(p_id uuid) returns void
  language plpgsql security definer set search_path to 'public' as
$fn$
declare
  n public.bid_notices; st public.bid_settings; ai public.bid_ai_reads; use_ai boolean; has_ai boolean;
  er text[]; hint text[]; reg text[]; sc text; kind text; unread boolean := false;
  t text; lnames text; k text; s_lbl text; s_pt int := 0;
  mc text[]; dregs text[]; hit text[]; d_pt int := 0; d_lbl text; resident boolean := false;
  amt numeric; fit boolean := false; score int; lvl text; notes text[] := '{}'; bdg text;
begin
  select * into n from public.bid_notices where id = p_id;
  if not found then return; end if;
  select * into st from public.bid_settings where id = 1;
  select * into ai from public.bid_ai_reads a where a.notice_id = n.id and a.status in ('ok', 'low', 'nofile') order by a.created_at desc limit 1;
  has_ai := ai.id is not null and ai.status in ('ok', 'low') and ai.human_check is distinct from 'wrong';
  use_ai := ai.id is not null and ai.status = 'ok' and ai.human_check is distinct from 'wrong';
  select coalesce(array_agg(distinct r), '{}') into er from public.bid_entities e, unnest(e.regions) r where e.active;
  hint := public.bid_region_short(concat_ws(' ', n.title, n.org_name, n.demand_name));

  -- 지역 구분: API 지역제한 → 공고문 판독(ok) → 지역 정보를 주지 않는 출처면 공고명·기관 이름으로 추정
  if coalesce(array_length(n.regions, 1), 0) > 0 then
    reg := n.regions;
  elsif use_ai and ai.result->'region'->>'limited' = 'true' then
    reg := public.bid_region_short(coalesce((select string_agg(x, ' ') from jsonb_array_elements_text(ai.result->'region'->'regions') x), '')
                                   || ' ' || coalesce(ai.result->'region'->>'text', ''));
    if coalesce(array_length(reg, 1), 0) = 0 then reg := null; unread := true; end if;
  end if;
  if coalesce(array_length(reg, 1), 0) > 0 then
    if reg && er then sc := 'local'; kind := case when reg <@ er then '단독' else '묶음' end;
    else sc := 'other'; kind := '다른 지역'; end if;
  elsif use_ai and ai.result->'region'->>'limited' = 'false' then
    sc := 'national'; kind := '전국';
  elsif unread or '지역정보없음' = any (coalesce(n.flags, '{}')) or '지역제한' = any (coalesce(n.flags, '{}'))
        or (coalesce(btrim(n.region_raw), '') <> '' and n.region_raw !~ '전국') then
    if hint && er then sc := 'local'; kind := '추정'; reg := array(select unnest(hint) intersect select unnest(er));
    else sc := 'national'; kind := '지역 모름'; end if;
  else
    sc := 'national'; kind := '전국';
  end if;

  -- 강점 분야: 공고명 + 면허 이름(API · 공고문 판독)에서 키워드, 강점 면허 코드가 판정에서 일치
  t := public.bid_norm_text(n.title);
  lnames := public.bid_norm_text(concat_ws(' ',
    (select string_agg(coalesce(it->>'name', ''), ' ') from jsonb_array_elements(coalesce(n.license_groups, '[]'::jsonb)) g, jsonb_array_elements(g) it),
    case when has_ai and jsonb_typeof(ai.result->'license_groups') = 'array' then
      (select string_agg(coalesce(it->>'name', ''), ' ') from jsonb_array_elements(ai.result->'license_groups') g, jsonb_array_elements(case when jsonb_typeof(g) = 'array' then g else '[]'::jsonb end) it) end));
  select coalesce(array_agg(distinct c), '{}') into mc from public.bid_notice_judgments j, unnest(coalesce(j.matched, '{}')) c where j.notice_id = n.id;
  -- 높음(공고명 → 강점 면허 일치 → 면허 이름) → 보통(공고명 → 면허 이름). 같은 묶음 안은 설정 순서
  select x into k from unnest(coalesce(st.strong_high, '{}')) with ordinality u(x, o)
   where public.bid_norm_text(x) <> '' and position(public.bid_norm_text(x) in t) > 0 order by o limit 1;
  if k is not null then s_pt := 4; s_lbl := k;
  else
    select x into k from unnest(coalesce(st.strong_licenses, '{}')) with ordinality u(x, o) where x = any (mc) order by o limit 1;
    if k is not null then s_pt := 4; s_lbl := coalesce(st.license_names->>k, k);
    else
      select x into k from unnest(coalesce(st.strong_high, '{}')) with ordinality u(x, o)
       where public.bid_norm_text(x) <> '' and position(public.bid_norm_text(x) in lnames) > 0 order by o limit 1;
      if k is not null then s_pt := 4; s_lbl := k;
      else
        select x into k from unnest(coalesce(st.strong_mid, '{}')) with ordinality u(x, o)
         where public.bid_norm_text(x) <> '' and position(public.bid_norm_text(x) in t) > 0 order by o limit 1;
        if k is null then
          select x into k from unnest(coalesce(st.strong_mid, '{}')) with ordinality u(x, o)
           where public.bid_norm_text(x) <> '' and position(public.bid_norm_text(x) in lnames) > 0 order by o limit 1;
        end if;
        if k is not null then s_pt := 2; s_lbl := k; end if;
      end if;
    end if;
  end if;
  if s_lbl is not null then notes := notes || ('강점: ' || s_lbl); end if;

  -- 거리: 공고명(일하는 곳) → 수요기관 → 공고기관 순으로 처음 시도가 나오는 곳(지역본부 이름보다 공고명이 정확)
  dregs := public.bid_region_short(n.title);
  if coalesce(array_length(dregs, 1), 0) = 0 then dregs := public.bid_region_short(n.demand_name); end if;
  if coalesce(array_length(dregs, 1), 0) = 0 then dregs := public.bid_region_short(n.org_name); end if;
  if coalesce(array_length(dregs, 1), 0) > 0 then
    hit := array(select unnest(dregs) intersect select unnest(er));
    if coalesce(array_length(hit, 1), 0) > 0 then d_pt := 3; d_lbl := '관내: ' || array_to_string(hit, '·');
    else
      hit := array(select unnest(dregs) intersect select jsonb_array_elements_text(coalesce(st.distance_tiers->'near', '[]'::jsonb)));
      if coalesce(array_length(hit, 1), 0) > 0 then d_pt := 2; d_lbl := '인근: ' || array_to_string(hit, '·');
      else
        hit := array(select unnest(dregs) intersect select jsonb_array_elements_text(coalesce(st.distance_tiers->'mid', '[]'::jsonb)));
        if coalesce(array_length(hit, 1), 0) > 0 then d_pt := 1; d_lbl := '중간 거리: ' || array_to_string(hit, '·');
        else d_pt := -1; d_lbl := '원거리: ' || array_to_string(dregs, '·'); end if;
      end if;
    end if;
    select true into resident from unnest(coalesce(st.resident_keywords, '{}')) x
     where public.bid_norm_text(x) <> '' and position(public.bid_norm_text(x) in t) > 0 limit 1;
    if coalesce(resident, false) then d_pt := d_pt * 2; d_lbl := d_lbl || '(상주·감리 ×2)'; end if;
    notes := notes || d_lbl;
  end if;

  -- 금액 적정
  amt := coalesce(n.est_price, round(n.base_amount / 1.1));
  fit := amt is not null and st.rec_price_lo is not null and amt >= st.rec_price_lo and (st.price_max is null or amt <= st.price_max);
  if fit then notes := notes || '금액 적정'::text; end if;

  score := s_pt + d_pt + case when fit then 1 else 0 end;
  lvl := case when score >= coalesce(st.rec_level_high, 6) then 'high' when score >= coalesce(st.rec_level_mid, 3) then 'mid' else 'low' end;

  insert into public.bid_notice_rank (notice_id, scope, scope_kind, regions, score, level, note, updated_at)
  values (n.id, sc, kind, reg, score, lvl, nullif(array_to_string(notes, ' · '), ''), now())
  on conflict (notice_id) do update set scope = excluded.scope, scope_kind = excluded.scope_kind, regions = excluded.regions,
    score = excluded.score, level = excluded.level, note = excluded.note, updated_at = excluded.updated_at;

  -- 지역을 공고명·기관 이름으로 추정한 공고 = 법인 지역이 겹치는 법인 판정에 「○○ 추정」 배지(판정은 그대로)
  if kind = '추정' then
    for bdg, k in select array_to_string(array(select unnest(e.regions) intersect select unnest(hint)), '·') || ' 추정', e.id::text
                    from public.bid_entities e where e.active and e.regions && hint loop
      update public.bid_notice_judgments j set badges = coalesce(j.badges, '{}') || bdg
       where j.notice_id = n.id and j.entity_id = k::uuid and not (bdg = any (coalesce(j.badges, '{}')));
    end loop;
  end if;
end $fn$;
comment on function public.bid_rank_notice(uuid) is '공고 지역 구분(local/national/other)·추천 점수 계산 → bid_notice_rank. bid_judge_notice 끝에서 부름';
revoke all on function public.bid_rank_notice(uuid) from public, anon, authenticated;
grant execute on function public.bid_rank_notice(uuid) to service_role;

-- ── 기존 함수 고치기(정의 문자열 바꾸기 — 자리가 하나씩일 때만) ───────────────────────
do $do$
declare d text; f text; r record;
  -- 판정 끝에 지역 구분·점수
  j_a text := E'  end loop;\nend';
  j_b text := E'  end loop;\n  perform public.bid_rank_notice(n.id);\nend';
begin
  d := pg_get_functiondef('public.bid_judge_notice(uuid)'::regprocedure);
  if position('bid_rank_notice' in d) = 0 then
    if (length(d) - length(replace(d, j_a, ''))) <> length(j_a) then raise exception '바꿀 자리가 하나가 아님: bid_judge_notice'; end if;
    execute replace(d, j_a, j_b);
  end if;

  foreach f in array array['public.bid_list(jsonb)', 'public.bid_calendar(jsonb)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('bid_notice_rank' in d) > 0 then continue; end if;
    for r in select * from (values
        (E'  res jsonb;\nbegin\n',
         E'  v_tab text := nullif(p->>''tab'', '''');\n  v_min text := coalesce(nullif(p->>''min'', ''''), ''include'');\n  v_minp numeric := (select s.national_min_price from public.bid_settings s where s.id = 1);\n  v_sort text := coalesce(nullif(p->>''sort'', ''''), ''date'');\n  res jsonb;\nbegin\n'),
        (E'           n.flags, n.contract_method, n.award_method,\n',
         E'           n.flags, n.contract_method, n.award_method, k.scope, k.score,\n'),
        (E'      from public.bid_notices n\n     where n.is_latest\n',
         E'      from public.bid_notices n left join public.bid_notice_rank k on k.notice_id = n.id\n     where n.is_latest\n'),
        (E'       and (v_pm = ''include'' or public.bid_price_shown(n.est_price, n.base_amount, n.source, n.notice_no, v_pcap) = (v_pm <> ''only''))\n',
         E'       and (v_pm = ''include'' or public.bid_price_shown(n.est_price, n.base_amount, n.source, n.notice_no, v_pcap) = (v_pm <> ''only''))\n       and (v_min = ''include'' or public.bid_min_shown(n.est_price, n.base_amount, n.source, n.notice_no, v_minp) = (v_min <> ''only''))\n'),
        (E'     where (v_cx or not b.canceled)\n',
         E'     where (v_cx or not b.canceled)\n       and (v_tab is null or (case when v_tab = ''local'' then b.scope = ''local'' else coalesce(b.scope, ''national'') <> ''local'' end))\n')
      ) v(a, b) loop
      if (length(d) - length(replace(d, r.a, ''))) <> length(r.a) then raise exception '바꿀 자리가 하나가 아님: % / %', f, left(r.a, 40); end if;
      d := replace(d, r.a, r.b);
    end loop;
    if f = 'public.bid_list(jsonb)' then
      for r in select * from (values
          (E'    select b.id, b.ts, (timezone(v_tz, b.ts))::date d\n', E'    select b.id, b.ts, b.score, (timezone(v_tz, b.ts))::date d\n'),
          (E'    select f.id, f.d, f.ts,\n', E'    select f.id, f.d, f.ts, f.score,\n'),
          (E'     group by f.id, f.d, f.ts\n', E'     group by f.id, f.d, f.ts, f.score\n'),
          (E'row_number() over (order by case when v_desc', E'row_number() over (order by case when v_sort = ''rec'' then coalesce(rv2.score, 0) end desc nulls last, case when v_desc'),
          (E'                 ''review'', (select to_jsonb(rv)',
           E'                 ''rank'', (select to_jsonb(rk) - ''notice_id'' from public.bid_notice_rank rk where rk.notice_id = n.id),\n                 ''review'', (select to_jsonb(rv)')
        ) v(a, b) loop
        if (length(d) - length(replace(d, r.a, ''))) <> length(r.a) then raise exception '바꿀 자리가 하나가 아님: bid_list / %', left(r.a, 40); end if;
        d := replace(d, r.a, r.b);
      end loop;
    end if;
    execute d;
  end loop;
end $do$;

-- 오늘 요약 — 알림 문구 「부산 N건 · 전국 추천 N건」 자리(local · national_rec). total · ok 는 예전 그대로
create or replace function public.bid_summary(p_tz text default 'Asia/Seoul'::text) returns jsonb
  language sql stable set search_path to 'public' as
$function$
  with t as (
    select distinct on (coalesce(n.no_norm, n.source || n.notice_no)) n.id, n.est_price, n.base_amount, n.source, n.notice_no, k.scope, k.level
      from public.bid_notices n left join public.bid_notice_rank k on k.notice_id = n.id
     where n.is_latest and public.bid_price_shown(n.est_price, n.base_amount, n.source, n.notice_no, (select case when s.price_mode = 'exclude' then s.price_max end from public.bid_settings s where s.id = 1)) and n.first_seen_at >= now() - interval '2 days'
       and timezone(p_tz, n.first_seen_at)::date = timezone(p_tz, now())::date
  ), u as (
    select t.*, exists (select 1 from public.bid_notice_judgments j where j.notice_id = t.id and j.verdict in ('가능', '협정', '확인')) okv from t
  )
  select jsonb_build_object('total', count(*), 'ok', count(*) filter (where okv),
    'local', count(*) filter (where okv and scope = 'local'),
    'national_rec', count(*) filter (where okv and coalesce(scope, 'national') <> 'local' and level = 'high'
                                      and public.bid_min_shown(est_price, base_amount, source, notice_no, (select s.national_min_price from public.bid_settings s where s.id = 1))))
    from u
$function$;

commit;
