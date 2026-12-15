-- 입찰관리 tune2 — 시험(02 본문 적용 → 예시 공고 다시 판정 → 결과를 예외 메시지로 → 전부 rollback)
begin;

alter table public.bid_settings
  add column if not exists notice_only_keywords text[] not null default '{}',
  add column if not exists no_close_days integer not null default 30,
  add column if not exists closed_status_patterns text[] not null default '{}';
do $c$ begin
  if not exists (select 1 from pg_constraint where conname = 'bid_settings_no_close_days_chk') then
    alter table public.bid_settings add constraint bid_settings_no_close_days_chk check (no_close_days between 1 and 365);
  end if;
end $c$;
update public.bid_settings
   set notice_only_keywords = array['심사위원 변경', '심사위원 명단', '평가위원 명단', '결과 공고', '심사결과 공고', '개찰결과', '낙찰자 결정',
                                    '설명회 개최 안내', '설명회 안내', '사전규격 공개', '규격 사전 공개'],
       closed_status_patterns = array['입찰완료', '결과발표', '개찰완료', '유찰', '낙찰']
 where id = 1 and notice_only_keywords = '{}';
grant update (notice_only_keywords, no_close_days, closed_status_patterns) on public.bid_settings to authenticated;

alter table public.bid_notice_rank
  add column if not exists close_eff timestamptz,
  add column if not exists close_basis text;

do $p$
declare d text; o text; c int;
begin
  -- 1) 판정: 안내 공고 키워드
  d := pg_get_functiondef('public.bid_judge_notice(uuid)'::regprocedure);
  o := 'ofk text; sole text; lic_none boolean;';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'judge decl'; end if;
  d := replace(d, o, 'ofk text; sole text; nok text; lic_none boolean;');
  o := '  -- 지역 추정(업종 없는 출처 순서용)';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'judge anchor1'; end if;
  d := replace(d, o, '  -- 안내 공고(tune2): 심사위원 변경·결과 공고처럼 입찰 참여 대상이 아닌 공고 — 공고명에 설정 글자가 있으면 법인과 무관하게 불가
  nok := null;
  if t <> '''' then
    select k into nok from unnest(coalesce(st.notice_only_keywords, ''{}'')) k where public.bid_norm_text(k) <> '''' and position(public.bid_norm_text(k) in t) > 0 limit 1;
  end if;
' || o);
  o := '      verdict := ''불가''; reasons := reasons || (''수의시담 — 참여 불가('' || sole || '')'');
    end if;
';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'judge anchor2'; end if;
  d := replace(d, o, o || '    if nok is not null then
      verdict := ''불가''; reasons := reasons || (''안내 공고 — 입찰 대상 아님('' || nok || '')'');
    end if;
');
  execute d;

  -- 2) 점수: 실제로 쓸 마감 + 「마감 추정」 배지
  d := pg_get_functiondef('public.bid_rank_notice(uuid)'::regprocedure);
  o := 'amt numeric; fit boolean := false;';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'rank decl'; end if;
  d := replace(d, o, 'amt numeric; ce timestamptz; cb text; cs text; fit boolean := false;');
  o := '  insert into public.bid_notice_rank (notice_id, scope, scope_kind, regions, score, level, note, updated_at)
  values (n.id, sc, kind, reg, score, lvl, nullif(array_to_string(notes, '' · ''), ''''), now())
  on conflict (notice_id) do update set scope = excluded.scope, scope_kind = excluded.scope_kind, regions = excluded.regions,
    score = excluded.score, level = excluded.level, note = excluded.note, updated_at = excluded.updated_at;';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'rank insert'; end if;
  d := replace(d, o, '  -- 실제로 쓸 마감(tune2): 투찰마감 → 개찰일 → 진행 상태가 입찰 끝(설정 closed_status_patterns)이면 공고일 → 공고일 + N일(설정 no_close_days)
  if n.bid_close_at is not null then ce := n.bid_close_at; cb := ''close'';
  elsif n.open_at is not null then ce := n.open_at; cb := ''open'';
  else
    select x into cs from unnest(coalesce(st.closed_status_patterns, ''{}'')) x where btrim(x) <> '''' and position(btrim(x) in coalesce(n.notice_kind, '''')) > 0 limit 1;
    if cs is not null then ce := coalesce(n.bid_begin_at, n.first_seen_at); cb := ''status'';
    else ce := coalesce(n.bid_begin_at, n.first_seen_at) + make_interval(days => coalesce(st.no_close_days, 30)); cb := ''posted''; end if;
  end if;
  insert into public.bid_notice_rank (notice_id, scope, scope_kind, regions, score, level, note, close_eff, close_basis, updated_at)
  values (n.id, sc, kind, reg, score, lvl, nullif(array_to_string(notes, '' · ''), ''''), ce, cb, now())
  on conflict (notice_id) do update set scope = excluded.scope, scope_kind = excluded.scope_kind, regions = excluded.regions,
    score = excluded.score, level = excluded.level, note = excluded.note, close_eff = excluded.close_eff, close_basis = excluded.close_basis,
    updated_at = excluded.updated_at;
  if cb <> ''close'' then
    bdg := case cb when ''open'' then ''마감 추정(개찰일)'' when ''status'' then ''마감 추정(상태: '' || n.notice_kind || '')''
                   else ''마감 추정(공고일+'' || coalesce(st.no_close_days, 30) || ''일)'' end;
    update public.bid_notice_judgments j set badges = coalesce(j.badges, ''{}'') || bdg
     where j.notice_id = n.id and not (bdg = any (coalesce(j.badges, ''{}'')));
  end if;');
  execute d;

  -- 3) 목록: 마감 지남 판단 = 실제로 쓸 마감
  d := pg_get_functiondef('public.bid_list(jsonb)'::regprocedure);
  o := 'k.scope, k.score, n.bid_close_at cl,';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'list cl'; end if;
  d := replace(d, o, 'k.scope, k.score, coalesce(n.bid_close_at, k.close_eff) cl,');
  o := 'when ''reg'' then n.reg_close_at else n.bid_close_at end';
  c := (length(d) - length(replace(d, o, ''))) / length(o);
  if c <> 2 then raise exception 'list ts %', c; end if;
  d := replace(d, o, 'when ''reg'' then n.reg_close_at else coalesce(n.bid_close_at, k.close_eff) end');
  o := '(n.bid_close_at is null or n.bid_close_at >= v_now';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'list default'; end if;
  d := replace(d, o, '(coalesce(n.bid_close_at, k.close_eff) is null or coalesce(n.bid_close_at, k.close_eff) >= v_now');
  execute d;
end $p$;

do $t$
declare r text := ''; x record; ids uuid[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select auth_id from public.users where role = 'admin' and auth_id is not null limit 1), 'role', 'authenticated')::text, true);
  select array_agg(id) into ids from public.bid_notices where is_latest and (notice_no in ('B5202603598','B5202603835','B5202604041','R26BK01658511')
      or title like '%사전규격 공개%' or title like '%규격 사전 공개%' or title like '%대사리1배수문%' or title like '백학지구%');
  perform public.bid_judge_notice(i) from unnest(ids) i;
  for x in select n.notice_no, left(n.title,24) t, k.close_basis cb, timezone('Asia/Seoul',k.close_eff)::date ce, (k.close_eff < now()) past,
               (select string_agg(j.verdict||':'||array_to_string(j.badges,','),'/') from bid_notice_judgments j where j.notice_id=n.id) v
             from bid_notices n join bid_notice_rank k on k.notice_id=n.id where n.id = any(ids) order by 1 loop
    r := r || x.notice_no || '|' || x.t || '|' || x.cb || '|' || x.ce || '|past=' || x.past || '|' || coalesce(x.v,'') || E'\n';
  end loop;
  raise exception 'TEST%', E'\n' || r;
end $t$;
rollback;
