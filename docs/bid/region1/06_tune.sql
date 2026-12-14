-- 06_tune.sql — 첫 적용 뒤 고래입찰 투찰 건 대조로 점수 규칙 다듬기 (2026-12-14) — 02 의 최종본과 같은 함수
-- 영향: bid_rank_notice 다시 만들기(강점 = 공고명 먼저 · 거리 = 공고명 → 수요기관 → 공고기관) · bid_settings.rec_price_lo 1억 → 5천만 · 지금 공고 다시 채움
begin;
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

update public.bid_settings set rec_price_lo = 50000000 where id = 1 and rec_price_lo = 100000000;
commit;
do $b$ declare r record; c int := 0; begin
  for r in select id from public.bid_notices where is_latest order by id loop perform public.bid_rank_notice(r.id); c := c + 1; end loop;
  raise notice 'ranked %', c;
end $b$;
