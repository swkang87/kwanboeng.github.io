-- 입찰관리 tune4 — 마감 지난 공고의 공고문 본문만 비우기(줄은 남김)
-- 영향 범위: bid_settings 새 칸 text_keep_days(기본 90, 0 = 정리 안 함) · bid_notice_texts 상태 'expired' + 칸 expired_at ·
--   새 표 bid_text_purge_logs(정리 기록) · 새 함수 bid_text_purge(서버 전용) · pg_cron 'bid-text-purge' 매일 03:30 KST.
--   기존 예약(bid-collect · bid-ai · chat-due)은 건드리지 않음. DELETE 없음 — 본문 칸만 null.
begin;
alter table public.bid_settings add column if not exists text_keep_days int not null default 90;
alter table public.bid_settings drop constraint if exists bid_settings_text_keep_days_chk;
alter table public.bid_settings add constraint bid_settings_text_keep_days_chk check (text_keep_days between 0 and 3650);
grant update (text_keep_days) on public.bid_settings to authenticated;

alter table public.bid_notice_texts add column if not exists expired_at timestamptz;
alter table public.bid_notice_texts drop constraint bid_notice_texts_status_check;
alter table public.bid_notice_texts add constraint bid_notice_texts_status_check check (status = any (array['ok','notext','failed','expired']));

create table if not exists public.bid_text_purge_logs (
  id bigserial primary key,
  ran_at timestamptz not null default now(),
  trigger text not null default 'cron',
  keep_days int not null,
  cleared int not null default 0,
  cleared_bytes bigint not null default 0,
  remaining int not null default 0,
  ms int,
  note text
);
alter table public.bid_text_purge_logs enable row level security;
drop policy if exists bid_text_purge_logs_select on public.bid_text_purge_logs;
create policy bid_text_purge_logs_select on public.bid_text_purge_logs for select to authenticated using ((select public.has_perm('bid')));
revoke all on public.bid_text_purge_logs from anon, authenticated;
grant select on public.bid_text_purge_logs to authenticated;

-- 정리 대상 = 본문이 있고 · 그 공고의 실제로 쓸 마감(투찰마감 → bid_notice_rank.close_eff)이 keep_days 일 넘게 지났고 ·
--   검토 상태가 참여(join)·검토 중(reviewing)이 아닌 줄. 본문(text)만 비우고 status 'expired' — 글자 수·해시·형식·판독 기록·판정은 그대로.
create or replace function public.bid_text_purge(p_limit int default 500, p_trigger text default 'cron', p_days int default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $f$
declare
  t0 timestamptz := clock_timestamp();
  v_days int;
  v_n int := 0;
  v_bytes bigint := 0;
  v_left int := 0;
  v_lim int := least(greatest(coalesce(p_limit, 500), 1), 5000);
begin
  select coalesce(p_days, text_keep_days) into v_days from public.bid_settings where id = 1;
  -- p_days = 시험용(0 = 마감 지난 것 전부). 설정값 0 = 정리 안 함
  if p_days is null and coalesce(v_days, 0) <= 0 then
    insert into public.bid_text_purge_logs(trigger, keep_days, note, ms) values (coalesce(p_trigger, 'cron'), coalesce(v_days, 0), '보관 일수 0 — 정리 안 함', 0);
    return jsonb_build_object('ok', true, 'off', true, 'cleared', 0);
  end if;
  with cand as (
    select t.id, octet_length(t.text) as b from public.bid_notice_texts t
      join public.bid_notices n on n.id = t.notice_id
      left join public.bid_notice_rank k on k.notice_id = t.notice_id
     where t.text is not null
       and coalesce(n.bid_close_at, k.close_eff) < now() - make_interval(days => v_days)
       and not exists (select 1 from public.bid_reviews r where r.source = n.source and r.notice_no = n.notice_no and r.status in ('join', 'reviewing'))
     order by coalesce(n.bid_close_at, k.close_eff)
     limit v_lim
     for update of t skip locked
  ), up as (
    update public.bid_notice_texts t
       set text = null, status = 'expired', expired_at = now(),
           error = '보관 기간(' || v_days || '일)이 지나 본문을 비움 — 「다시 읽기」로 다시 받음'
      from cand where t.id = cand.id
     returning cand.b
  )
  select count(*), coalesce(sum(b), 0) into v_n, v_bytes from up;
  -- 남은 대상(다음 회차)
  select count(*) into v_left from public.bid_notice_texts t
    join public.bid_notices n on n.id = t.notice_id
    left join public.bid_notice_rank k on k.notice_id = t.notice_id
   where t.text is not null
     and coalesce(n.bid_close_at, k.close_eff) < now() - make_interval(days => v_days)
     and not exists (select 1 from public.bid_reviews r where r.source = n.source and r.notice_no = n.notice_no and r.status in ('join', 'reviewing'));
  insert into public.bid_text_purge_logs(trigger, keep_days, cleared, cleared_bytes, remaining, ms)
    values (coalesce(p_trigger, 'cron'), v_days, v_n, v_bytes, v_left, (extract(epoch from clock_timestamp() - t0) * 1000)::int);
  return jsonb_build_object('ok', true, 'keep_days', v_days, 'cleared', v_n, 'remaining', v_left);
end $f$;
revoke all on function public.bid_text_purge(int, text, int) from public, anon, authenticated;

select cron.schedule('bid-text-purge', '30 18 * * *', $c$select public.bid_text_purge(500, 'cron')$c$);
commit;
