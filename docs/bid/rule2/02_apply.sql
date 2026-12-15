-- 입찰관리 rule2 — 공고문 속 법정 등록 자격 판독
-- 영향 범위:
--   새 표 bid_qual_dict(요구 자격 사전 — 데이터, 보기 = bid 권한, 쓰기 = bid 권한)
--   bid_settings.held_quals(회사 보유 자격, 새 칸 — 처음 값 = 사전 중 회사 면허 코드와 이어지는 것)
--   bid_settings.work_keywords 에서 「성능평가」 빼기(1행)
--   bid_judge_notice: 마지막 규칙 판독의 quals(확실한 요구 자격)가 회사 보유 자격·면허에 없으면
--     공동도급 불허 = 불가(「공고문: ○○ 요구」) / 허용·모름 = 협정, 사람이 「공고문 확인 ✓」 한 공고는 배지만.
--     함수 본문은 지금 정의에 글자 끼워 넣기(01 스냅샷 = 원래 정의).
begin;

create table if not exists public.bid_qual_dict (
  qual text primary key,                 -- 자격 이름(대표)
  aliases text[] not null default '{}',  -- 공고문에서 찾는 다른 말
  fields jsonb not null default '[]',    -- 분야 [{name, aliases[], code}] — code = 나라장터 업종코드(없으면 null)
  code text,                             -- 분야가 없을 때 나라장터 업종코드
  note text,
  sort int not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.bid_qual_dict enable row level security;
drop policy if exists bid_qual_dict_select on public.bid_qual_dict;
create policy bid_qual_dict_select on public.bid_qual_dict for select to authenticated using ((select public.has_perm('bid')));
drop policy if exists bid_qual_dict_write on public.bid_qual_dict;
create policy bid_qual_dict_write on public.bid_qual_dict for update to authenticated using ((select public.has_perm('bid'))) with check ((select public.has_perm('bid')));
drop policy if exists bid_qual_dict_insert on public.bid_qual_dict;
create policy bid_qual_dict_insert on public.bid_qual_dict for insert to authenticated with check ((select public.has_perm('bid')));
revoke all on public.bid_qual_dict from anon, authenticated;
grant select, insert, update on public.bid_qual_dict to authenticated;

insert into public.bid_qual_dict (qual, aliases, fields, code, sort, note) values
 ('안전진단전문기관', '{}', '[{"name":"교량및터널","aliases":["교량 및 터널","교량·터널","교량터널"],"code":"1395"},{"name":"수리","aliases":[],"code":"1398"},{"name":"항만","aliases":[],"code":"1396"},{"name":"건축","aliases":[],"code":"1397"},{"name":"종합","aliases":[],"code":"4963"}]', null, 10, '시설물안전법 제28조'),
 ('안전점검전문기관', '{}', '[{"name":"토목","aliases":[],"code":"6208"},{"name":"건축","aliases":[],"code":null},{"name":"설비","aliases":[],"code":null}]', null, 20, '시설물안전법'),
 ('지하안전영향평가 전문기관', '{지하안전평가 전문기관,지하안전평가전문기관,지하안전영향평가전문기관}', '[]', '4735', 30, '지하안전법'),
 ('측량업', '{}', '[{"name":"공공측량","aliases":[],"code":"5023"},{"name":"일반측량","aliases":[],"code":"5024"},{"name":"수치지도제작","aliases":["수치지도"],"code":"5029"},{"name":"영상처리","aliases":[],"code":"5028"},{"name":"지하시설물측량","aliases":["지하시설물"],"code":"5031"},{"name":"측지측량","aliases":["측지"],"code":"5021"},{"name":"지적측량","aliases":["지적"],"code":"5022"}]', null, 40, '공간정보관리법 — 등록 분야'),
 ('건축사사무소', '{건축사업무신고,건축사 업무신고,건축사사무소개설신고}', '[]', '4817', 50, '건축사법'),
 ('감정평가법인', '{감정평가사무소,감정평가법인등}', '[]', '1443', 60, '감정평가법'),
 ('정보통신공사업', '{}', '[]', '0036', 70, '정보통신공사업법'),
 ('전기공사업', '{}', '[]', '0037', 80, '전기공사업법'),
 ('소방시설업', '{소방시설설계업,소방시설공사업,소방공사감리업,전문소방시설설계업,전문소방공사감리업}', '[]', null, 90, '소방시설공사업법'),
 ('문화재수리업', '{문화유산수리업,국가유산수리업,문화재수리업자}', '[]', null, 100, '문화유산수리법'),
 ('환경영향평가업', '{}', '[]', '7413', 110, '환경영향평가법'),
 ('산림기술용역업', '{}', '[{"name":"종합","aliases":[],"code":"4166"},{"name":"산림경영","aliases":[],"code":"4167"},{"name":"산림생태","aliases":["산림생태,공학","산림생태·공학"],"code":"4168"}]', null, 120, '산림기술법'),
 ('매장유산 조사기관', '{매장문화재 조사기관,매장유산조사기관,매장문화재조사기관}', '[]', '6781', 130, '매장유산법'),
 ('기술사사무소', '{}', '[{"name":"토질지질","aliases":["토질·지질","토질,지질","토질 및 지질"],"code":"7378"},{"name":"구조","aliases":[],"code":"7377"},{"name":"도로및공항","aliases":["도로·공항","도로,공항"],"code":"7375"},{"name":"정보통신","aliases":[],"code":"1320"},{"name":"도시계획","aliases":[],"code":"1351"}]', null, 140, '기술사법')
on conflict (qual) do nothing;

alter table public.bid_settings add column if not exists held_quals text[] not null default '{}';
grant update (held_quals) on public.bid_settings to authenticated;
-- 처음 값 = 사전 중 회사 면허 코드(bid_entities.licenses)와 이어지는 것만(사람이 확인할 것은 비워 둠)
update public.bid_settings set held_quals = (
  select coalesce(array_agg(distinct x order by x), '{}') from (
    select d.qual || '/' || (f->>'name') x from public.bid_qual_dict d, jsonb_array_elements(d.fields) f
     where (f->>'code') in (select unnest(licenses) from public.bid_entities where active)
    union
    select d.qual from public.bid_qual_dict d where d.code in (select unnest(licenses) from public.bid_entities where active)
  ) s)
 where id = 1 and held_quals = '{}';

-- 「성능평가」는 안전진단전문기관 업무(승우 확인) — 우리 업무 키워드에서 뺌
update public.bid_settings set work_keywords = array_remove(work_keywords, '성능평가') where id = 1 and '성능평가' = any (work_keywords);

-- 판정 함수: 지금 정의에 요구 자격 확인을 끼워 넣음
do $p$
declare d text; d0 text;
begin
  d := pg_get_functiondef('public.bid_judge_notice(uuid)'::regprocedure); d0 := d;
  d := replace(d, 'k0 int; ai_reg text[]; ai_rlim text; joint_doc boolean := false; jd boolean;',
    'k0 int; ai_reg text[]; ai_rlim text; joint_doc boolean := false; jd boolean;
  qg jsonb; qitem jsonb; q_ok boolean; q_unmet text[]; q_unsure text[]; jq boolean; q_checked boolean; q_api text[];   -- rule2');
  d := replace(d, '  hint := public.bid_region_hint(n.title, n.demand_name, n.org_name);',
    '  hint := public.bid_region_hint(n.title, n.demand_name, n.org_name);
  -- rule2: 공고문 속 법정 등록 자격 — 마지막 규칙 판독(ok·low, 사람 「틀림」 아님)의 quals. 공동도급은 판독 글자 우선(낮음이어도), 없으면 API
  qg := null; jq := n.joint_allowed;
  if ai.id is not null and ai.status in (''ok'', ''low'') and ai.human_check is distinct from ''wrong'' then
    qg := ai.result->''quals'';
    jd := case ai.result->''joint''->>''allowed'' when ''허용'' then true when ''의무'' then true when ''불허'' then false end;
    if jd is not null then jq := jd; end if;
  end if;
  q_api := array(select distinct x->>''code'' from jsonb_array_elements(coalesce(n.license_groups, ''[]''::jsonb)) g2, jsonb_array_elements(g2) x where coalesce(x->>''code'', '''') not in ('''', ''-''));
  q_checked := exists (select 1 from public.bid_reviews r where r.source = n.source and r.notice_no = n.notice_no and r.doc_checked);');
  d := replace(d, '    if sole is not null then
      verdict := ''불가''; reasons := reasons || (''수의시담 — 참여 불가('' || sole || '')'');',
    '    -- rule2: 요구 자격 — 사전 업종코드가 회사 면허에 있거나 API 면허에 이미 나온 코드(API 판정이 다룸)거나 회사 보유 자격(설정)에 있으면 통과
    q_unmet := ''{}''; q_unsure := ''{}'';
    if jsonb_typeof(qg) = ''array'' then
      for g in select value from jsonb_array_elements(qg) loop
        q_ok := false;
        for qitem in select value from jsonb_array_elements(coalesce(g->''any_of'', ''[]''::jsonb)) loop
          if coalesce(qitem->>''code'', '''') <> '''' and ((qitem->>''code'') = any (e.licenses) or (qitem->>''code'') = any (q_api)) then q_ok := true; end if;
          if exists (select 1 from unnest(coalesce(st.held_quals, ''{}'')) h
                      where btrim(h) = qitem->>''qual'' or btrim(h) = (qitem->>''qual'') || ''/'' || coalesce(qitem->>''field'', '''')
                         or (qitem->>''field'' is null and btrim(h) like (qitem->>''qual'') || ''/%'')) then q_ok := true; end if;
        end loop;
        if not q_ok then
          if coalesce((g->>''certain'')::boolean, false) then q_unmet := q_unmet || (g->>''label''); else q_unsure := q_unsure || (g->>''label''); end if;
        end if;
      end loop;
    end if;
    if coalesce(array_length(q_unmet, 1), 0) > 0 then
      if q_checked then
        badges := badges || (''공고문 자격: '' || left(array_to_string(q_unmet, '', ''), 80) || '' 요구(확인 ✓ 공고 — 판정 그대로)'');
      elsif verdict <> ''불가'' then
        if jq is false then
          verdict := ''불가''; reasons := reasons || (''공고문: '' || array_to_string(q_unmet, '', '') || '' 요구'');
        else
          verdict := ''협정''; reasons := reasons || (''공고문: '' || array_to_string(q_unmet, '', '') || '' 요구 — 협정'' || case when jq is null then ''(공동도급 허용 여부 확인)'' else '''' end);
        end if;
      else
        reasons := (''공고문: '' || array_to_string(q_unmet, '', '') || '' 요구'') || reasons;   -- 이미 불가 = 판정 그대로, 사유만 맨 앞에
      end if;
    end if;
    if coalesce(array_length(q_unsure, 1), 0) > 0 and verdict <> ''불가'' then
      badges := badges || (''공고문 자격 확인: '' || left(array_to_string(q_unsure, '', ''), 80));
    end if;
    if sole is not null then
      verdict := ''불가''; reasons := reasons || (''수의시담 — 참여 불가('' || sole || '')'');');
  if d = d0 or position('q_unmet' in d) = 0 or position('q_checked := exists' in d) = 0 or position('qg jsonb;' in d) = 0 then
    raise exception 'rule2: 판정 함수 끼워 넣기 실패(글자 자리가 바뀜)';
  end if;
  execute d;
end $p$;
commit;
