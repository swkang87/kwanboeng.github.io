-- 입찰관리 tune4 — 시험(실제 DB · 한 블록 안 · 끝에 예외로 전부 되돌림)
-- 지금은 정리 대상이 0줄(모두 마감 전) → 블록 안에서 본문 있는 공고 2건의 투찰마감을 100일 전으로 옮겨 대상을 만들고,
--   그중 1건은 검토 「참여」로 둔 뒤 bid_text_purge 를 부른다. 마지막 RAISE 로 모든 변경이 되돌아감.
do $t$
declare
  a uuid; b uuid; r jsonb; r0 jsonb; ra jsonb;
  pass int := 0; fail int := 0; msg text := '';
  v int; v2 int; v_reads0 int; v_reads1 int; v_logs0 int;
begin
  select notice_id into a from public.bid_notice_texts where text is not null group by notice_id order by count(*) desc limit 1;
  select notice_id into b from public.bid_notice_texts where text is not null and notice_id <> a group by notice_id order by count(*) desc limit 1;
  select count(*) into v_reads0 from public.bid_ai_reads;
  select count(*) into v_logs0 from public.bid_text_purge_logs;

  -- T1 지금 그대로(설정 90일) = 0줄
  r0 := public.bid_text_purge(500, 'test');
  if (r0->>'cleared')::int = 0 then pass := pass + 1; else fail := fail + 1; msg := msg || ' T1:' || r0; end if;

  -- 대상 만들기: 두 공고 마감을 100일 전으로, b 는 「참여」
  update public.bid_notices set bid_close_at = now() - interval '100 days' where id in (a, b);
  insert into public.bid_reviews(source, notice_no, status)
    select source, notice_no, 'join' from public.bid_notices where id = b;

  -- T2 설정 0 = 정리 안 함
  update public.bid_settings set text_keep_days = 0 where id = 1;
  r := public.bid_text_purge(500, 'test');
  if (r->>'off')::boolean is true and (select count(*) from public.bid_notice_texts where notice_id = a and text is null and status = 'expired') = 0 then pass := pass + 1; else fail := fail + 1; msg := msg || ' T2:' || r; end if;
  update public.bid_settings set text_keep_days = 90 where id = 1;

  -- T3 90일 기준 → a 만 비움(b = 참여라 빠짐)
  select count(*) into v from public.bid_notice_texts where notice_id = a and text is not null;
  r := public.bid_text_purge(500, 'test');
  if (r->>'cleared')::int = v then pass := pass + 1; else fail := fail + 1; msg := msg || ' T3:' || r || ' want ' || v; end if;
  -- T4 a: 본문 null · status expired · 글자 수·해시·형식 그대로
  if not exists (select 1 from public.bid_notice_texts where notice_id = a and status = 'expired' and (text is not null or chars = 0 or input_hash is null or file_type is null or expired_at is null))
     and (select count(*) from public.bid_notice_texts where notice_id = a and status = 'expired') = v then pass := pass + 1; else fail := fail + 1; msg := msg || ' T4'; end if;
  -- T5 b(참여) 본문 그대로
  if not exists (select 1 from public.bid_notice_texts where notice_id = b and (text is null and status = 'expired')) then pass := pass + 1; else fail := fail + 1; msg := msg || ' T5'; end if;
  -- T6 판독 기록 그대로
  select count(*) into v_reads1 from public.bid_ai_reads;
  if v_reads1 = v_reads0 then pass := pass + 1; else fail := fail + 1; msg := msg || ' T6'; end if;
  -- T7 기록 남음(T1·T2·T3 = 3줄, 비운 줄 수)
  if (select count(*) from public.bid_text_purge_logs) = v_logs0 + 3 and (select cleared from public.bid_text_purge_logs order by id desc limit 1) = v then pass := pass + 1; else fail := fail + 1; msg := msg || ' T7'; end if;
  -- T8 시험용 N=0 = 마감 지난 것 전부(다른 마감 지난 공고도 비움) — b(참여)는 그대로, 남은 대상 0
  ra := public.bid_text_purge(500, 'test', 0);
  if (ra->>'remaining')::int = 0 and not exists (select 1 from public.bid_notice_texts where notice_id = b and status = 'expired') then pass := pass + 1; else fail := fail + 1; msg := msg || ' T8:' || ra; end if;
  -- T9 b 를 「검토 중」 → 그대로 빠짐 / 「불참」 → 비움
  update public.bid_reviews set status = 'reviewing' where (source, notice_no) = (select source, notice_no from public.bid_notices where id = b);
  r := public.bid_text_purge(500, 'test', 0);
  if (r->>'cleared')::int = 0 then pass := pass + 1; else fail := fail + 1; msg := msg || ' T9a:' || r; end if;
  update public.bid_reviews set status = 'skip' where (source, notice_no) = (select source, notice_no from public.bid_notices where id = b);
  select count(*) into v2 from public.bid_notice_texts where notice_id = b and text is not null;
  r := public.bid_text_purge(500, 'test', 0);
  if (r->>'cleared')::int = v2 then pass := pass + 1; else fail := fail + 1; msg := msg || ' T9b:' || r; end if;
  -- T10 한 번에 최대 p_limit 줄
  update public.bid_notice_texts set status = 'ok', text = 'x', expired_at = null where notice_id in (a, b);
  r := public.bid_text_purge(1, 'test', 0);
  if (r->>'cleared')::int = 1 and (r->>'remaining')::int = v + v2 - 1 then pass := pass + 1; else fail := fail + 1; msg := msg || ' T10:' || r; end if;
  -- T11 직원은 함수·기록 쓰기 불가(실행 권한 없음)
  if not has_function_privilege('authenticated', 'public.bid_text_purge(int, text, int)', 'execute')
     and not has_table_privilege('authenticated', 'public.bid_text_purge_logs', 'insert')
     and not has_table_privilege('authenticated', 'public.bid_notice_texts', 'update') then pass := pass + 1; else fail := fail + 1; msg := msg || ' T11'; end if;
  -- T12 예약 4개(기존 3 + 새 1)
  if (select count(*) from cron.job where jobname in ('bid-collect', 'bid-ai', 'chat-due')) = 3
     and (select schedule from cron.job where jobname = 'bid-text-purge') = '30 18 * * *' then pass := pass + 1; else fail := fail + 1; msg := msg || ' T12'; end if;

  raise exception 'TUNE4TEST pass=% fail=% a_rows=% b_rows=% %', pass, fail, v, v2, msg;
end $t$;
