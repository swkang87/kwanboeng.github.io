-- 입찰관리 2단계-b — 공고문 규칙 판독(비용 0) + 「승강기」 키워드 좁히기 (2026-12-11)
-- 영향 범위
--   · bid_ai_reads: 칸 method('ai' | 'rule', 기본 'ai') + 검사 + 색인. 새 표 없음(작업지시서 — 같은 표를 방식 칸으로 구분)
--   · bid_ai_targets(p_limit, p_method): 방식별 대상(규칙 판독은 규칙 판독 기록만 보고 고름, AI 는 규칙 판독이 확정(ok)한 공고를 건너뜀)
--   · bid_ai_usage(): rule(규칙 판독 오늘 건수·확정/확인 필요·마지막 실행) 추가, AI today 는 method = 'ai' 만
--   · bid_judge_notice: 판독이 low 이고 PQ 통보면 배지 「PQ 통보 업체만」, 규칙 판독 low = 「규칙 판독: 확인 필요」(AI 는 그대로 「AI 확인 필요」)
--   · bid_list · bid_calendar: 「PQ·협상 빼기/만」 판정에 「PQ 통보 업체만」 배지도 넣음(PQ 통보 공고가 기본 「빼기」에서 빠짐)
--   · bid_settings.other_field_keywords: 「승강기」 → 「승강기 유지」·「승강기 운행」(승강기 교체공사 감독권한대행 = 건설사업관리 면허로 참가 가능)
--   · bid_license_alias: 출처 'doc'(공고문 규칙 판독 전용) 업종 이름 사전 — 우리에게 없는 필수 면허 신호 = 코드 '-'. 설정 화면 「업종 대응표」에서 추가·수정
-- 되돌리기 = 03_rollback.sql(backup.bid_rule1_20261211 의 함수 본문·설정 값). 업무 데이터 행 삭제 없음.
begin;

-- 1) 판독 방식 칸
alter table public.bid_ai_reads add column if not exists method text not null default 'ai';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'bid_ai_reads_method_chk') then
    alter table public.bid_ai_reads add constraint bid_ai_reads_method_chk check (method in ('ai', 'rule'));
  end if;
end $$;
create index if not exists bid_ai_reads_notice_method on public.bid_ai_reads (notice_id, method, created_at desc);
comment on column public.bid_ai_reads.method is '판독 방식: ai = Claude API(키 있을 때만) · rule = 공고문 규칙 판독(정규식, 비용 0). model 칸 = 규칙 판(rule-v1 …)';

-- 2) 판독 대상(방식별)
drop function if exists public.bid_ai_targets(integer);
create or replace function public.bid_ai_targets(p_limit integer default 5, p_method text default 'ai')
 returns table(notice_id uuid, prio integer)
 language sql stable security definer set search_path to 'public'
as $function$
  with c as (
    select n.id, n.bid_close_at, n.joint_allowed, n.flags,
           (select array_agg(j.verdict) from public.bid_notice_judgments j where j.notice_id = n.id) vs,
           (select bool_or('면허 공고문 확인' = any (coalesce(j.badges, '{}'))) from public.bid_notice_judgments j where j.notice_id = n.id) lb
      from public.bid_notices n
     where n.is_latest and not n.canceled and n.bid_close_at > now()
       and jsonb_typeof(n.attachments) = 'array' and jsonb_array_length(n.attachments) > 0
       and not ('업종대기' = any (coalesce(n.flags, '{}'))) and not ('상세대기' = any (coalesce(n.flags, '{}')))
       and not exists (select 1 from public.bid_ai_reads a where a.notice_id = n.id and a.method = coalesce(p_method, 'ai')
                        and (a.status <> 'failed' or a.created_at > now() - interval '2 hours'))
       and (select count(*) from public.bid_ai_reads a where a.notice_id = n.id and a.method = coalesce(p_method, 'ai') and a.status = 'failed') < 3
       and (coalesce(p_method, 'ai') = 'rule'
            or not exists (select 1 from public.bid_ai_reads r where r.notice_id = n.id and r.method = 'rule' and r.status = 'ok' and r.human_check is distinct from 'wrong'))
  ), p as (
    select c.id, case when c.lb then 1
                      when '확인' = any (c.vs) then 2
                      when '협정' = any (c.vs) then 3
                      when '가능' = any (c.vs) and (c.joint_allowed is null or '자격확인' = any (coalesce(c.flags, '{}'))) then 4 end pr,
           c.bid_close_at
      from c
  )
  select p.id, p.pr from p where p.pr is not null order by p.pr, p.bid_close_at limit greatest(coalesce(p_limit, 5), 0)
$function$;
revoke all on function public.bid_ai_targets(integer, text) from public, anon, authenticated;

-- 3) 사용량(규칙 판독 줄 추가)
create or replace function public.bid_ai_usage()
 returns jsonb language sql stable set search_path to 'public'
as $function$
  -- 보기 권한은 표 RLS(has_perm('bid'))가 정함 — 권한 없으면 숫자 0·설정 없음
  select jsonb_build_object(
    'today', (select count(*) from public.bid_ai_reads a where a.method = 'ai' and a.api_calls > 0 and timezone('Asia/Seoul', a.created_at)::date = timezone('Asia/Seoul', now())::date),
    'month_krw', (select coalesce(round(sum(a.cost_krw)), 0) from public.bid_ai_reads a where date_trunc('month', timezone('Asia/Seoul', a.created_at)) = date_trunc('month', timezone('Asia/Seoul', now()))),
    'month_reads', (select count(*) from public.bid_ai_reads a where a.method = 'ai' and a.api_calls > 0 and date_trunc('month', timezone('Asia/Seoul', a.created_at)) = date_trunc('month', timezone('Asia/Seoul', now()))),
    'daily_max', s.ai_daily_max, 'budget_krw', s.ai_month_budget_krw, 'enabled', s.ai_enabled, 'model', s.ai_model, 'model_retry', s.ai_model_retry,
    'checked_ok', (select count(*) from public.bid_ai_reads a where a.human_check = 'ok'),
    'checked_wrong', (select count(*) from public.bid_ai_reads a where a.human_check = 'wrong'),
    'rule', (select jsonb_build_object(
               'today', count(*) filter (where timezone('Asia/Seoul', a.created_at)::date = timezone('Asia/Seoul', now())::date),
               'today_ok', count(*) filter (where a.status = 'ok' and timezone('Asia/Seoul', a.created_at)::date = timezone('Asia/Seoul', now())::date),
               'today_low', count(*) filter (where a.status = 'low' and timezone('Asia/Seoul', a.created_at)::date = timezone('Asia/Seoul', now())::date),
               'today_nofile', count(*) filter (where a.status in ('nofile', 'failed') and timezone('Asia/Seoul', a.created_at)::date = timezone('Asia/Seoul', now())::date),
               'ok', count(*) filter (where a.status = 'ok'), 'low', count(*) filter (where a.status = 'low'),
               'nofile', count(*) filter (where a.status in ('nofile', 'failed')),
               'checked_ok', count(*) filter (where a.human_check = 'ok'), 'checked_wrong', count(*) filter (where a.human_check = 'wrong'),
               'last_at', max(a.created_at), 'version', (array_agg(a.model order by a.created_at desc))[1])
             from public.bid_ai_reads a where a.method = 'rule'),
    'state', (select to_jsonb(x) from public.bid_ai_state x where x.id = 1))
  from public.bid_settings s where s.id = 1
$function$;

-- 4) 판정 함수 — 배지(방식·PQ 통보). 본문은 바꾸기 전 그대로 두고 한 곳만 바꾼다
do $do$
declare d text; o text; nw text;
begin
  select pg_get_functiondef('public.bid_judge_notice(uuid)'::regprocedure) into d;
  o := $o$    elsif ai.id is not null and ai.status = 'low' and ai.human_check is distinct from 'wrong' then badges := badges || 'AI 확인 필요'::text;$o$;
  nw := $n$    elsif ai.id is not null and ai.status = 'low' and ai.human_check is distinct from 'wrong' and coalesce(ai.result->>'prequalified_only', 'false') = 'true' then badges := badges || 'PQ 통보 업체만'::text;
    elsif ai.id is not null and ai.status = 'low' and ai.human_check is distinct from 'wrong' then badges := badges || (case when ai.method = 'rule' then '규칙 판독: 확인 필요' else 'AI 확인 필요' end);$n$;
  if position(o in d) = 0 then raise exception 'bid_judge_notice: 바꿀 줄을 찾지 못함'; end if;
  execute replace(d, o, nw);
end $do$;

-- 5) 목록·달력 — 「PQ·협상」 판정에 PQ 통보 배지 포함
do $do$
declare f text; d text; o text; nw text;
begin
  o := $o$(('PQ' = any (coalesce(b.flags, '{}')) or coalesce($o$;
  nw := $n$(('PQ' = any (coalesce(b.flags, '{}')) or exists (select 1 from public.bid_notice_judgments jq where jq.notice_id = b.id and 'PQ 통보 업체만' = any (jq.badges)) or coalesce($n$;
  foreach f in array array['public.bid_list(jsonb)', 'public.bid_calendar(jsonb)'] loop
    select pg_get_functiondef(f::regprocedure) into d;
    if position(o in d) = 0 then raise exception '%: 바꿀 글자를 찾지 못함', f; end if;
    execute replace(d, o, nw);
  end loop;
end $do$;

-- 6) 다른 분야 제외 키워드: 승강기 → 승강기 유지 · 승강기 운행
update public.bid_settings
   set other_field_keywords = (select array_agg(distinct k order by k) from unnest(array_remove(other_field_keywords, '승강기') || array['승강기 유지', '승강기 운행']) k) 
 where id = 1 and '승강기' = any (other_field_keywords);

-- 7) 공고문 규칙 판독 업종 사전(출처 'doc' — 공고문 글자 전용, API 판정에는 안 씀). 코드 '-' = 우리 면허 아님(필수 면허 신호)
insert into public.bid_license_alias (source, alias, code, note)
select 'doc', a, c, '규칙 판독 사전(2026-12-11)'
  from (values
    ('건축사업무신고', '-'), ('건축사 업무신고', '-'), ('건축사사무소', '-'), ('건축사사무소 개설신고', '-'),
    ('안전진단전문기관', '-'), ('산업디자인전문회사', '-'), ('소프트웨어사업자', '-'), ('학술연구용역', '-'), ('학술연구용역업', '-'),
    ('상하수도설비공사업', '-'), ('토목공사업', '-'), ('토목건축공사업', '-'), ('건축공사업', '-'), ('조경공사업', '-'),
    ('전기공사업', '-'), ('정보통신공사업', '-'), ('소방시설공사업', '-'), ('전문소방시설공사업', '-'), ('소방시설설계업', '-'), ('소방공사감리업', '-'),
    ('기계설비공사업', '-'), ('기계가스설비공사업', '-'), ('문화재수리업', '-'), ('문화유산수리업', '-'), ('전력기술관리법에 의한 설계업', '-'),
    ('전력시설물 설계업', '-'), ('전력시설물 공사감리업', '-'), ('정보통신용역업', '-'), ('비디오물제작업', '-'), ('환경영향평가업', '-'),
    ('측량업(공공측량업)', '5023'), ('공공측량업', '5023'), ('지하시설물측량업', '5031'), ('안전점검전문기관(토목)', '6208'),
    ('건설엔지니어링업(설계,사업관리-건설사업관리)', '4969'), ('건설엔지니어링업(설계·사업관리-건설사업관리)', '4969'),
    ('건설엔지니어링업(설계,사업관리-일반)', '4967'), ('건설엔지니어링업(설계·사업관리-일반)', '4967'),
    ('건설엔지니어링업(설계,사업관리-설계등용역-일반)', '4968'), ('건설엔지니어링업(설계·사업관리-설계등용역-일반)', '4968'),
    ('지하안전영향평가 전문기관', '4735'), ('지질연구조사서비스', '6866')
  ) v(a, c)
on conflict (source, alias_norm) do nothing;

commit;
