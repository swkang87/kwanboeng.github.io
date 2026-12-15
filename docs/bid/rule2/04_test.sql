-- 입찰관리 rule2 — 시험(실제 DB · 한 블록 안 · 끝에 예외로 전부 되돌림)
-- 열린 공고 하나(판정 「확인」, 면허 제한 없음 · 키워드)에 가짜 규칙 판독 줄(quals)을 넣어 bid_judge_notice 의 요구 자격 규칙을 본다.
-- 가짜 줄은 created_at 을 1초씩 늘려 「마지막 판독」이 되게 함. 마지막 RAISE 로 모든 변경(판독 줄·검토·설정·판정)이 되돌아감.
do $t$
declare
  x uuid; t uuid; n record; e uuid;
  pass int := 0; fail int := 0; msg text := ''; k int := 0;
  v text; rs text[]; bs text[];
  q_unmet_g jsonb := '[{"label":"안전진단전문기관[수리]","any_of":[{"qual":"안전진단전문기관","field":"수리","code":"1398"}],"certain":true}]';
  q_or_held jsonb := '[{"label":"안전진단전문기관[교량및터널] 또는 안전점검전문기관[토목]","any_of":[{"qual":"안전진단전문기관","field":"교량및터널","code":"1395"},{"qual":"안전점검전문기관","field":"토목","code":"6208"}],"certain":true}]';
  q_unsure jsonb := '[{"label":"건축사사무소","any_of":[{"qual":"건축사사무소","field":null,"code":"4817"}],"certain":false,"why":"「또는」"}]';
  q_held_field jsonb := '[{"label":"측량업[공공측량]","any_of":[{"qual":"측량업","field":"공공측량","code":"5023"}],"certain":true}]';
  q_nofield jsonb := '[{"label":"측량업","any_of":[{"qual":"측량업","field":null,"code":null}],"certain":true}]';
begin
  -- 시험 공고: 열린 g2b 공고 중 판정 「확인」 + 사유 「면허 제한 없음 — 키워드」, 첨부 있음
  select j.notice_id, j.entity_id into x, e from public.bid_notice_judgments j join public.bid_notices nn on nn.id = j.notice_id
   where nn.is_latest and not nn.canceled and nn.bid_close_at > now() and j.verdict = '확인' and j.reasons[1] like '면허 제한 없음 — 키워드%'
     and not exists (select 1 from public.bid_reviews r where r.source = nn.source and r.notice_no = nn.notice_no)
   order by nn.bid_close_at limit 1;
  select * into n from public.bid_notices where id = x;
  select id into t from public.bid_notices where notice_no = 'R26BK01898052' and is_latest limit 1;

  -- 가짜 판독 넣고 다시 판정하는 도우미(블록 안 반복)
  -- T1 대상 공고: 불가 + 사유 맨 앞 「공고문: 안전진단전문기관[수리·종합] 요구」
  perform public.bid_judge_notice(t);
  select verdict, reasons into v, rs from public.bid_notice_judgments where notice_id = t limit 1;
  if v = '불가' and rs[1] = '공고문: 안전진단전문기관[수리·종합] 요구' then pass := pass + 1; else fail := fail + 1; msg := msg || ' T1:' || v || coalesce(rs[1], ''); end if;

  -- T2 회사 보유 자격에 「안전진단전문기관/수리」를 넣으면 대상 공고의 공고문 사유가 사라짐
  update public.bid_settings set held_quals = held_quals || '{안전진단전문기관/수리}' where id = 1;
  perform public.bid_judge_notice(t);
  select reasons into rs from public.bid_notice_judgments where notice_id = t limit 1;
  if not exists (select 1 from unnest(rs) r where r like '공고문: %요구%') then pass := pass + 1; else fail := fail + 1; msg := msg || ' T2:' || array_to_string(rs, '/'); end if;
  update public.bid_settings set held_quals = array_remove(held_quals, '안전진단전문기관/수리') where id = 1;

  -- T3 요구 자격 없음 + 공동도급 허용 → 협정(「— 협정」)
  k := k + 1;
  insert into public.bid_ai_reads(notice_id, source, notice_no, notice_ord, status, method, model, trigger, created_at, result)
    values (x, n.source, n.notice_no, n.notice_ord, 'low', 'rule', 'rule-test', 'dry', now() + make_interval(secs => k),
            jsonb_build_object('quals', q_unmet_g, 'joint', jsonb_build_object('allowed', '허용')));
  perform public.bid_judge_notice(x);
  select verdict, reasons into v, rs from public.bid_notice_judgments where notice_id = x and entity_id = e;
  if v = '협정' and array_to_string(rs, '/') like '%공고문: 안전진단전문기관[수리] 요구 — 협정%' then pass := pass + 1; else fail := fail + 1; msg := msg || ' T3:' || v || array_to_string(rs, '/'); end if;

  -- T4 같은 요구 + 공동도급 불허 → 불가(「공고문: … 요구」)
  k := k + 1;
  insert into public.bid_ai_reads(notice_id, source, notice_no, notice_ord, status, method, model, trigger, created_at, result)
    values (x, n.source, n.notice_no, n.notice_ord, 'low', 'rule', 'rule-test', 'dry', now() + make_interval(secs => k),
            jsonb_build_object('quals', q_unmet_g, 'joint', jsonb_build_object('allowed', '불허')));
  perform public.bid_judge_notice(x);
  select verdict, reasons into v, rs from public.bid_notice_judgments where notice_id = x and entity_id = e;
  if v = '불가' and '공고문: 안전진단전문기관[수리] 요구' = any (rs) then pass := pass + 1; else fail := fail + 1; msg := msg || ' T4:' || v || array_to_string(rs, '/'); end if;

  -- T5 「또는」 묶음 중 하나(안전점검전문기관/토목)를 보유 → 판정 「확인」 그대로
  k := k + 1;
  insert into public.bid_ai_reads(notice_id, source, notice_no, notice_ord, status, method, model, trigger, created_at, result)
    values (x, n.source, n.notice_no, n.notice_ord, 'low', 'rule', 'rule-test', 'dry', now() + make_interval(secs => k),
            jsonb_build_object('quals', q_or_held, 'joint', jsonb_build_object('allowed', '불허')));
  perform public.bid_judge_notice(x);
  select verdict, reasons into v, rs from public.bid_notice_judgments where notice_id = x and entity_id = e;
  if v = '확인' and not exists (select 1 from unnest(rs) r where r like '공고문: %요구%') then pass := pass + 1; else fail := fail + 1; msg := msg || ' T5:' || v; end if;

  -- T6 보유 분야(측량업/공공측량) = 통과 · 분야 없는 요구(측량업)는 측량업/어느 분야든 보유하면 통과
  k := k + 1;
  insert into public.bid_ai_reads(notice_id, source, notice_no, notice_ord, status, method, model, trigger, created_at, result)
    values (x, n.source, n.notice_no, n.notice_ord, 'low', 'rule', 'rule-test', 'dry', now() + make_interval(secs => k),
            jsonb_build_object('quals', q_held_field || q_nofield, 'joint', jsonb_build_object('allowed', '불허')));
  perform public.bid_judge_notice(x);
  select verdict into v from public.bid_notice_judgments where notice_id = x and entity_id = e;
  if v = '확인' then pass := pass + 1; else fail := fail + 1; msg := msg || ' T6:' || v; end if;

  -- T7 확실하지 않은 요구 = 판정 그대로 + 배지 「공고문 자격 확인: …」
  k := k + 1;
  insert into public.bid_ai_reads(notice_id, source, notice_no, notice_ord, status, method, model, trigger, created_at, result)
    values (x, n.source, n.notice_no, n.notice_ord, 'low', 'rule', 'rule-test', 'dry', now() + make_interval(secs => k),
            jsonb_build_object('quals', q_unsure, 'joint', jsonb_build_object('allowed', '불허')));
  perform public.bid_judge_notice(x);
  select verdict, badges into v, bs from public.bid_notice_judgments where notice_id = x and entity_id = e;
  if v = '확인' and exists (select 1 from unnest(bs) b where b like '공고문 자격 확인: 건축사사무소%') then pass := pass + 1; else fail := fail + 1; msg := msg || ' T7:' || v || array_to_string(bs, '/'); end if;

  -- T8 사람이 「공고문 확인 ✓」 한 공고 = 판정 그대로 + 배지만
  k := k + 1;
  insert into public.bid_ai_reads(notice_id, source, notice_no, notice_ord, status, method, model, trigger, created_at, result)
    values (x, n.source, n.notice_no, n.notice_ord, 'low', 'rule', 'rule-test', 'dry', now() + make_interval(secs => k),
            jsonb_build_object('quals', q_unmet_g, 'joint', jsonb_build_object('allowed', '불허')));
  insert into public.bid_reviews(source, notice_no, status, doc_checked) values (n.source, n.notice_no, 'reviewing', true);
  perform public.bid_judge_notice(x);
  select verdict, badges into v, bs from public.bid_notice_judgments where notice_id = x and entity_id = e;
  if v = '확인' and exists (select 1 from unnest(bs) b where b like '공고문 자격: 안전진단전문기관[수리] 요구(확인 ✓%') then pass := pass + 1; else fail := fail + 1; msg := msg || ' T8:' || v || array_to_string(bs, '/'); end if;
  update public.bid_reviews set doc_checked = false where source = n.source and notice_no = n.notice_no;   -- 방금 넣은 시험 줄(어차피 되돌림 · 삭제 안 씀)

  -- T9 사람 「틀림」 판독 = 요구 자격을 쓰지 않음
  update public.bid_ai_reads set human_check = 'wrong' where notice_id = x and model = 'rule-test' and created_at = now() + make_interval(secs => k);
  perform public.bid_judge_notice(x);
  select verdict, reasons into v, rs from public.bid_notice_judgments where notice_id = x and entity_id = e;
  if v = '확인' and not exists (select 1 from unnest(rs) r where r like '공고문: %요구%') then pass := pass + 1; else fail := fail + 1; msg := msg || ' T9:' || v || array_to_string(rs, '/'); end if;

  -- T10 「성능평가」가 우리 업무 키워드에서 빠짐 · 사전 14줄 · 보유 자격 처음 값에 안전진단전문기관 없음
  if not exists (select 1 from public.bid_settings where id = 1 and '성능평가' = any (work_keywords))
     and (select count(*) from public.bid_qual_dict) >= 14
     and not exists (select 1 from public.bid_settings s, unnest(s.held_quals) h where s.id = 1 and h like '안전진단전문기관%') then pass := pass + 1; else fail := fail + 1; msg := msg || ' T10'; end if;

  -- T11 권한: 사전 표·보유 자격 칸 = authenticated 쓰기 권한(정책은 has_perm('bid')), anon 없음
  if has_table_privilege('authenticated', 'public.bid_qual_dict', 'UPDATE') and not has_table_privilege('anon', 'public.bid_qual_dict', 'SELECT')
     and has_column_privilege('authenticated', 'public.bid_settings', 'held_quals', 'UPDATE')
     and not has_table_privilege('authenticated', 'public.bid_qual_dict', 'DELETE') then pass := pass + 1; else fail := fail + 1; msg := msg || ' T11'; end if;

  raise exception 'RULE2_TEST pass=% fail=% notice=% %', pass, fail, n.notice_no, msg;
end $t$;
