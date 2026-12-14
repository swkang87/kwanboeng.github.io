-- 입찰관리 tune1 (2026-12-14, v2.45.0) — 적용
-- 영향 범위:
--   1) 다시 판정 조각: bid_judge_part 조각 수 상한 64 → 1024, 새 함수 bid_judge_parts(p_size) = 공고 수 ÷ 조각 크기(화면이 먼저 물어 그만큼 부름)
--   2) bid_list: 추천순(sort rec)일 때 투찰마감 지난 공고는 늘 아래(같은 무리 안은 점수순 그대로)
--   3) bid_settings.other_field_keywords 에 선박 건조 말 3개(대체건조 · 선박건조 · 선박제조)
--   4) 새 표 bid_region_dict(시·군·구 → 시·도, 데이터 — 화면·SQL 로 고칠 수 있음) + bid_region_guess(글) · bid_region_hint(제목, 수요기관, 공고기관)
--      bid_rank_notice(지역 추정·거리) · bid_judge_notice(「지역 확인」 추정)가 제목 → 수요기관 → 공고기관 순으로 처음 나오는 시도를 씀(예전 = 셋을 합친 글)
--   판정 규칙(면허 조합 · 수의시담 · PQ·협상·5억·3천만)은 그대로. 업무 데이터 행 삭제 없음.
begin;

-- 4) 시·군·구 사전
create table if not exists public.bid_region_dict (
  name text not null,
  sido text not null,
  use_stem boolean not null default false,
  primary key (name, sido)
);
comment on table public.bid_region_dict is '입찰 지역 짐작용 시·군·구 → 시·도(짧은 이름). use_stem = 끝 글자(시·군)를 뺀 말로도 찾음(다른 뜻 낱말과 겹치면 false). 같은 이름이 여러 시도에 있으면(중구·고성군 등) 짐작에 쓰지 않음';
alter table public.bid_region_dict enable row level security;
drop policy if exists bid_region_dict_select on public.bid_region_dict;
create policy bid_region_dict_select on public.bid_region_dict for select to authenticated using ((select public.has_perm('bid')));
grant select on public.bid_region_dict to authenticated;
-- 시·도마다 시·군·구 이름(빈칸으로 나눔). 줄임(끝 「시」「군」 뺀 말)이 다른 뜻 낱말과 겹치는 것은 use_stem false
insert into public.bid_region_dict (name, sido, use_stem)
select nm, sd, char_length(nm) >= 3 and right(nm, 1) in ('시', '군') and not left(nm, char_length(nm) - 1) = any (string_to_array('강진 강화 거창 고령 고성 고양 공주 광명 광주 구리 남원 달성 보은 부여 상주 수원 안산 양주 영광 영양 예산 완주 음성 인제 장성 장수 정선 진도 진주', ' '))
  from (values
    ('서울', '종로구 중구 용산구 성동구 광진구 동대문구 중랑구 성북구 강북구 도봉구 노원구 은평구 서대문구 마포구 양천구 강서구 구로구 금천구 영등포구 동작구 관악구 서초구 강남구 송파구 강동구'),
    ('부산', '중구 서구 동구 영도구 부산진구 동래구 남구 북구 해운대구 사하구 금정구 강서구 연제구 수영구 사상구 기장군'),
    ('대구', '중구 동구 서구 남구 북구 수성구 달서구 달성군 군위군'),
    ('인천', '중구 동구 미추홀구 연수구 남동구 부평구 계양구 서구 강화군 옹진군 제물포구 영종구 검단구'),
    ('광주', '동구 서구 남구 북구 광산구'),
    ('대전', '동구 중구 서구 유성구 대덕구'),
    ('울산', '중구 남구 동구 북구 울주군'),
    ('경기', '수원시 성남시 의정부시 안양시 부천시 광명시 평택시 동두천시 안산시 고양시 과천시 구리시 남양주시 오산시 시흥시 군포시 의왕시 하남시 용인시 파주시 이천시 안성시 김포시 화성시 광주시 양주시 포천시 여주시 연천군 가평군 양평군'),
    ('강원', '춘천시 원주시 강릉시 동해시 태백시 속초시 삼척시 홍천군 횡성군 영월군 평창군 정선군 철원군 화천군 양구군 인제군 고성군 양양군'),
    ('충북', '청주시 충주시 제천시 보은군 옥천군 영동군 증평군 진천군 괴산군 음성군 단양군'),
    ('충남', '천안시 공주시 보령시 아산시 서산시 논산시 계룡시 당진시 금산군 부여군 서천군 청양군 홍성군 예산군 태안군'),
    ('전북', '전주시 군산시 익산시 정읍시 남원시 김제시 완주군 진안군 무주군 장수군 임실군 순창군 고창군 부안군'),
    ('전남', '목포시 여수시 순천시 나주시 광양시 담양군 곡성군 구례군 고흥군 보성군 화순군 장흥군 강진군 해남군 영암군 무안군 함평군 영광군 장성군 완도군 진도군 신안군'),
    ('경북', '포항시 경주시 김천시 안동시 구미시 영주시 영천시 상주시 문경시 경산시 의성군 청송군 영양군 영덕군 청도군 고령군 성주군 칠곡군 예천군 봉화군 울진군 울릉군'),
    ('경남', '창원시 진주시 통영시 사천시 김해시 밀양시 거제시 양산시 의령군 함안군 창녕군 고성군 남해군 하동군 산청군 함양군 거창군 합천군 마산합포구 마산회원구 진해구 성산구 의창구 마산 진해'),
    ('제주', '제주시 서귀포시')
  ) v(sd, list), unnest(string_to_array(v.list, ' ')) nm
on conflict (name, sido) do nothing;

create or replace function public.bid_region_guess(p text)
returns text[] language plpgsql stable set search_path to 'public' as $f$
declare s text := coalesce(p, ''); a text[];
begin
  if btrim(s) = '' then return '{}'; end if;
  a := public.bid_region_short(s);
  if coalesce(array_length(a, 1), 0) > 0 then return a; end if;
  select coalesce(array_agg(distinct y.sido), '{}') into a from (
    select tok, min(sido) sido from (
      select d.name tok, d.sido from public.bid_region_dict d
      union all
      select left(d.name, char_length(d.name) - 1), d.sido from public.bid_region_dict d where d.use_stem and char_length(d.name) >= 3
    ) x group by tok having count(distinct sido) = 1
  ) y where position(y.tok in s) > 0;
  return a;
end $f$;

create or replace function public.bid_region_hint(p_title text, p_demand text, p_org text)
returns text[] language plpgsql stable set search_path to 'public' as $f$
declare a text[];
begin
  a := public.bid_region_guess(p_title);
  if coalesce(array_length(a, 1), 0) = 0 then a := public.bid_region_guess(p_demand); end if;
  if coalesce(array_length(a, 1), 0) = 0 then a := public.bid_region_guess(p_org); end if;
  return coalesce(a, '{}');
end $f$;
revoke all on function public.bid_region_guess(text), public.bid_region_hint(text, text, text) from public, anon;

-- 함수 고치기(정의 글 바꾸기 — 바꿀 곳이 정확히 한 번 있어야 함)
do $do$
declare d text; f text;
begin
  -- bid_rank_notice: 추정용 hint · 거리용 dregs
  d := pg_get_functiondef('public.bid_rank_notice(uuid)'::regprocedure);
  f := $q$hint := public.bid_region_short(concat_ws(' ', n.title, n.org_name, n.demand_name));$q$;
  if (length(d) - length(replace(d, f, ''))) / length(f) <> 1 then raise exception 'rank hint 자리 %', f; end if;
  d := replace(d, f, $q$hint := public.bid_region_hint(n.title, n.demand_name, n.org_name);   -- tune1: 제목 → 수요기관 → 공고기관(시·군 사전 포함)$q$);
  f := $q$dregs := public.bid_region_short(n.title);
  if coalesce(array_length(dregs, 1), 0) = 0 then dregs := public.bid_region_short(n.demand_name); end if;
  if coalesce(array_length(dregs, 1), 0) = 0 then dregs := public.bid_region_short(n.org_name); end if;$q$;
  if (length(d) - length(replace(d, f, ''))) / length(f) <> 1 then raise exception 'rank dregs 자리'; end if;
  d := replace(d, f, $q$dregs := hint;   -- tune1: 시·군 사전 포함(bid_region_hint)$q$);
  execute d;

  -- bid_judge_notice: 「지역 확인」 추정 hint
  d := pg_get_functiondef('public.bid_judge_notice(uuid)'::regprocedure);
  f := $q$hint := public.bid_region_short(concat_ws(' ', n.title, n.org_name, n.demand_name));$q$;
  if (length(d) - length(replace(d, f, ''))) / length(f) <> 1 then raise exception 'judge hint 자리'; end if;
  d := replace(d, f, $q$hint := public.bid_region_hint(n.title, n.demand_name, n.org_name);   -- tune1: 제목 → 수요기관 → 공고기관(시·군 사전 포함)$q$);
  execute d;

  -- bid_list: 추천순이면 투찰마감 지난 공고는 아래
  d := pg_get_functiondef('public.bid_list(jsonb)'::regprocedure);
  f := $q$n.flags, n.contract_method, n.award_method, k.scope, k.score,$q$;
  if (length(d) - length(replace(d, f, ''))) / length(f) <> 1 then raise exception 'list base 자리'; end if;
  d := replace(d, f, $q$n.flags, n.contract_method, n.award_method, k.scope, k.score, n.bid_close_at cl,$q$);
  f := $q$select b.id, b.ts, b.score, (timezone(v_tz, b.ts))::date d$q$;
  if (length(d) - length(replace(d, f, ''))) / length(f) <> 1 then raise exception 'list f 자리'; end if;
  d := replace(d, f, $q$select b.id, b.ts, b.score, b.cl, (timezone(v_tz, b.ts))::date d$q$);
  f := $q$select f.id, f.d, f.ts, f.score,$q$;
  if (length(d) - length(replace(d, f, ''))) / length(f) <> 1 then raise exception 'list r 자리'; end if;
  d := replace(d, f, $q$select f.id, f.d, f.ts, f.score, f.cl,$q$);
  f := $q$group by f.id, f.d, f.ts, f.score$q$;
  if (length(d) - length(replace(d, f, ''))) / length(f) <> 1 then raise exception 'list group 자리'; end if;
  d := replace(d, f, $q$group by f.id, f.d, f.ts, f.score, f.cl$q$);
  f := $q$order by case when v_sort = 'rec' then coalesce(rv2.score, 0) end desc nulls last,$q$;
  if (length(d) - length(replace(d, f, ''))) / length(f) <> 1 then raise exception 'list order 자리'; end if;
  d := replace(d, f, $q$order by case when v_sort = 'rec' then case when rv2.cl < v_now then 1 else 0 end end asc nulls last, case when v_sort = 'rec' then coalesce(rv2.score, 0) end desc nulls last,$q$);
  execute d;
end $do$;

-- 1) 다시 판정 조각
create or replace function public.bid_judge_part(p_part integer, p_parts integer)
 returns integer language plpgsql security definer set search_path to 'public' as $f$
declare r record; c int := 0;
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') and not public.has_perm('bid') then
    raise exception '입찰관리 권한이 없습니다.' using errcode = '42501';
  end if;
  if p_parts is null or p_parts < 1 or p_parts > 1024 or p_part is null or p_part < 0 or p_part >= p_parts then
    raise exception '조각 번호가 잘못됐습니다' using errcode = '22023';
  end if;
  for r in select id from public.bid_notices
            where is_latest and (bid_close_at is null or bid_close_at > now() - interval '60 days')
              and ((hashtext(id::text) & 2147483647) % p_parts) = p_part loop
    perform public.bid_judge_notice(r.id); c := c + 1;
  end loop;
  return c;
end $f$;

-- 다시 판정할 공고 수 ÷ 조각 크기(기본 250 ≈ 조각 하나 1.6초) = 조각 수(8 이상)
create or replace function public.bid_judge_parts(p_size integer default 250)
 returns integer language plpgsql stable security definer set search_path to 'public' as $f$
declare c int;
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') and not public.has_perm('bid') then
    raise exception '입찰관리 권한이 없습니다.' using errcode = '42501';
  end if;
  select count(*) into c from public.bid_notices where is_latest and (bid_close_at is null or bid_close_at > now() - interval '60 days');
  return least(1024, greatest(8, ceil(c::numeric / greatest(50, coalesce(p_size, 250)))::int));
end $f$;
revoke all on function public.bid_judge_parts(integer) from public, anon;
grant execute on function public.bid_judge_parts(integer) to authenticated;

-- 3) 선박 건조 — 다른 분야 제외 키워드
update public.bid_settings
   set other_field_keywords = coalesce(other_field_keywords, '{}') || array(select x from unnest(array['대체건조', '선박건조', '선박제조']) x where not x = any (coalesce(other_field_keywords, '{}')))
 where id = 1;

commit;
