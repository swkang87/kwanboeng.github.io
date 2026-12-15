-- 입찰관리 tune3 — 적용 (2026-12-15, v2.47.0)
-- 영향 범위:
--   새 표 bid_notice_texts — 첨부 공고문(파일마다)의 뽑은 본문. 보기 = has_perm('bid'), 쓰기 = 서버(bid-ai)만
--   bid_reviews 칸 3개(skip_ord · skip_sig · amended_at) — 숨긴(불참) 때의 차수·지문, 정정으로 다시 보이게 된 시각(서버만 씀)
--   bid_notice_sig()        : 금액(추정가격)·지역·면허 지문
--   bid_review_reopen()     : 숨긴 공고에 새 차수가 들어와 지문이 다르면 상태를 새 공고로 + amended_at
--   bid_review_log_trg      : 불참으로 바꿀 때 지문 저장 · 사람이 상태를 바꾸면 amended_at 지움 · 자동 되살리기는 기록 이름 「자동(정정 공고)」
--   bid_judge_notice        : 끝에서 bid_review_reopen 부름
--   bid_list · bid_calendar : 인자 hidden(exclude 기본 · include · only — status 'skip' 을 고르면 include) — 숨긴(불참) 공고는 기본으로 뺌
--   bid_summary             : 참가 가능 숫자에서 숨긴 공고 뺌
-- 데이터 삭제 없음.
begin;

create table if not exists public.bid_notice_texts (
  id uuid primary key default gen_random_uuid(),
  notice_id uuid not null references public.bid_notices(id) on delete cascade,
  source text, notice_no text, notice_ord text,
  file_url text not null, file_name text, file_type text, file_bytes integer,
  status text not null check (status in ('ok', 'notext', 'failed')),
  chars integer, truncated boolean not null default false, text text, input_hash text, error text,
  via text, extracted_at timestamptz not null default now(),
  unique (notice_id, file_url)
);
alter table public.bid_notice_texts enable row level security;
drop policy if exists bid_notice_texts_select on public.bid_notice_texts;
create policy bid_notice_texts_select on public.bid_notice_texts for select to authenticated using ((select public.has_perm('bid')));
revoke all on public.bid_notice_texts from anon, authenticated;
grant select on public.bid_notice_texts to authenticated;

alter table public.bid_reviews
  add column if not exists skip_ord text,
  add column if not exists skip_sig text,
  add column if not exists amended_at timestamptz;

create or replace function public.bid_notice_sig(p_est numeric, p_regions text[], p_region_raw text, p_lic jsonb)
returns text language sql immutable set search_path = public as $f$
  select md5(concat_ws('|', coalesce(p_est::text, ''),
    coalesce((select string_agg(x, ',' order by x) from unnest(coalesce(p_regions, '{}')) x), ''),
    coalesce(btrim(p_region_raw), ''), coalesce(p_lic::text, '')))
$f$;

create or replace function public.bid_review_reopen(p_id uuid)
returns void language plpgsql security definer set search_path = public as $f$
declare n public.bid_notices; r public.bid_reviews;
begin
  select * into n from public.bid_notices where id = p_id;
  if not found then return; end if;
  select * into r from public.bid_reviews where source = n.source and notice_no = n.notice_no;
  if not found or r.status <> 'skip' or r.skip_ord is null or r.skip_ord = n.notice_ord then return; end if;
  -- 이 공고번호의 마지막 차수일 때만(정정 공고)
  if exists (select 1 from public.bid_notices m where m.source = n.source and m.notice_no = n.notice_no and lpad(m.notice_ord, 5, '0') > lpad(n.notice_ord, 5, '0')) then return; end if;
  if lpad(n.notice_ord, 5, '0') <= lpad(r.skip_ord, 5, '0') then return; end if;
  if public.bid_notice_sig(n.est_price, n.regions, n.region_raw, n.license_groups) = r.skip_sig then return; end if;
  perform set_config('kbsys.bid_reopen', '1', true);
  update public.bid_reviews set status = 'new', amended_at = now() where id = r.id;
  perform set_config('kbsys.bid_reopen', '', true);
end $f$;
revoke all on function public.bid_review_reopen(uuid) from public, anon, authenticated;

create or replace function public.bid_review_log_trg()
returns trigger language plpgsql security definer set search_path = public as $function$
declare me uuid := public.get_my_user_id(); nm text; f text; o jsonb; n jsonb; auto boolean := coalesce(current_setting('kbsys.bid_reopen', true), '') = '1';
  ln public.bid_notices;
begin
  select name into nm from public.users where id = me;
  if auto then nm := '자동(정정 공고)'; me := null; end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now(); new.updated_by := coalesce(me, new.updated_by);
    if new.doc_checked is distinct from old.doc_checked then
      new.doc_checked_by := case when new.doc_checked then me end; new.doc_checked_at := case when new.doc_checked then now() end;
    end if;
    o := to_jsonb(old);
  else
    new.updated_by := coalesce(me, new.updated_by);
    if new.doc_checked then new.doc_checked_by := me; new.doc_checked_at := now(); end if;
    o := '{}'::jsonb;
  end if;
  -- 숨김(불참) 지문(tune3): 사람이 상태를 바꾸면 「정정됨」 표시를 지우고, 불참이면 그때의 마지막 차수 지문을 저장
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    if not auto then new.amended_at := null; end if;
    if new.status = 'skip' then
      select * into ln from public.bid_notices where source = new.source and notice_no = new.notice_no order by lpad(notice_ord, 5, '0') desc limit 1;
      if found then new.skip_ord := ln.notice_ord; new.skip_sig := public.bid_notice_sig(ln.est_price, ln.regions, ln.region_raw, ln.license_groups); end if;
    end if;
  end if;
  n := to_jsonb(new);
  foreach f in array array['status','entity_ids','skip_reason','assignee','memo','doc_checked'] loop
    if (o->f) is distinct from (n->f) and not (tg_op = 'INSERT' and (n->f) in ('null'::jsonb, '""'::jsonb, '[]'::jsonb, 'false'::jsonb, '"new"'::jsonb)) then
      insert into public.bid_review_logs (review_id, source, notice_no, field, old_value, new_value, by_user, by_name)
      values (new.id, new.source, new.notice_no, f, o->>f, n->>f, me, nm);
    end if;
  end loop;
  return new;
end $function$;

do $p$
declare d text; o text; c int; fn text;
begin
  -- 판정 끝에서 숨김 되살리기 검사
  d := pg_get_functiondef('public.bid_judge_notice(uuid)'::regprocedure);
  o := '  perform public.bid_rank_notice(n.id);';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'judge anchor'; end if;
  d := replace(d, o, o || '
  perform public.bid_review_reopen(n.id);   -- tune3: 숨긴 공고에 금액·지역·면허가 바뀐 정정 차수가 들어오면 다시 보이게');
  execute d;

  -- 목록·달력: 숨긴(불참) 공고 거르기
  foreach fn in array array['public.bid_list(jsonb)', 'public.bid_calendar(jsonb)'] loop
    d := pg_get_functiondef(fn::regprocedure);
    o := '  v_sort text := coalesce(nullif(p->>''sort'', ''''), ''date'');';
    if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception '% decl', fn; end if;
    d := replace(d, o, o || '
  v_hid text := coalesce(nullif(p->>''hidden'', ''''), case when nullif(p->>''status'', '''') = ''skip'' then ''include'' else ''exclude'' end);   -- tune3: 숨긴(불참) 공고');
    o := '       and (v_src is null or b.source = v_src)
';
    if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception '% where', fn; end if;
    d := replace(d, o, o || '       and (v_hid = ''include'' or (coalesce(rv.status, ''new'') = ''skip'') = (v_hid = ''only''))
');
    execute d;
  end loop;

  -- 요약: 참가 가능 숫자에서 숨긴 공고 빼기
  d := pg_get_functiondef('public.bid_summary(text)'::regprocedure);
  o := 'j.verdict in (''가능'', ''협정'', ''확인'')) okv';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'summary'; end if;
  d := replace(d, o, 'j.verdict in (''가능'', ''협정'', ''확인''))
                     and not exists (select 1 from public.bid_reviews r where r.source = t.source and r.notice_no = t.notice_no and r.status = ''skip'') okv');
  execute d;
end $p$;

commit;
