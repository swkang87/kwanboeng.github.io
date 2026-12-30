-- 홈페이지 문의하기 → 메일 — 적용. 영향 범위: 새 표 2 · 새 함수 4 · 새 예약 2 (기존 표·함수·정책 변경 없음)
--   직원·비로그인은 표도 함수도 쓸 수 없음(RLS 켬 · 정책 0 · 권한 회수). Edge Function contact-inquiry(service_role)만 씀.
begin;
create table public.contact_settings (
  id           int primary key default 1 check (id = 1),
  enabled      boolean not null default true,
  mail_to      text[] not null,
  from_address text not null,
  from_name    text not null,
  origins      text[] not null,
  function_url text not null,
  daily_cap    int not null default 50 check (daily_cap >= 0),
  keep_days    int not null default 365 check (keep_days >= 30)
);
comment on table public.contact_settings is '홈페이지 문의 설정(받는 메일·보내는 주소·하루 상한·보관 일수) — 서버 전용';

create table public.contact_inquiries (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null unique,               -- 화면이 만든 번호. 다시 눌러도 한 건
  created_at  timestamptz not null default now(),
  topic       text not null check (char_length(topic) between 1 and 40),
  location    text check (char_length(location) <= 200),
  message     text not null check (char_length(message) between 5 and 4000),
  name        text not null check (char_length(name) between 1 and 80),
  phone       text check (char_length(phone) <= 40),
  email       text check (char_length(email) <= 200),
  from_page   text check (char_length(from_page) <= 200),
  consent_at  timestamptz not null,               -- 수집·이용, 국외 보관 동의 시각
  ip_hash     text,                               -- 날마다 바뀌는 암호값. 이틀 뒤 비움
  mail_status text not null default 'pending' check (mail_status in ('pending','sending','sent','failed')),
  attempts    int not null default 0,
  rejects     int not null default 0,             -- 메일 업체가 분명히 거절한 횟수(중복 방지 키에 씀)
  next_try_at timestamptz not null default now(),
  sent_at     timestamptz,
  mail_id     text,
  last_error  text,
  constraint contact_reach check (phone is not null or email is not null)
);
comment on table public.contact_inquiries is '홈페이지 문의(개인정보) — 서버 전용, 보관 기간이 지나면 예약 작업이 지움';
create index contact_inquiries_due on public.contact_inquiries (next_try_at) where mail_status <> 'sent';
create index contact_inquiries_created on public.contact_inquiries (created_at);

alter table public.contact_settings enable row level security;
alter table public.contact_inquiries enable row level security;
revoke all on public.contact_settings, public.contact_inquiries from public, anon, authenticated;
grant select on public.contact_settings to service_role;
grant select, insert, update on public.contact_inquiries to service_role;

-- 접수: 같은 접속 주소 10분 3건 · 하루 10건, 전체 하루 200건까지
create function public.contact_submit(p jsonb, p_ip_hash text) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('contact_submit'));
  select id into v_id from contact_inquiries where client_id = (p ->> 'client_id')::uuid;
  if v_id is not null then return jsonb_build_object('status', 'ok', 'id', v_id); end if;
  if (select count(*) from contact_inquiries where ip_hash = p_ip_hash and created_at > now() - interval '10 minutes') >= 3
     or (select count(*) from contact_inquiries where ip_hash = p_ip_hash and created_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('status', 'rate');
  end if;
  if (select count(*) from contact_inquiries where created_at > now() - interval '1 day') >= 200 then
    return jsonb_build_object('status', 'full');
  end if;
  insert into contact_inquiries (client_id, topic, location, message, name, phone, email, from_page, consent_at, ip_hash)
  values ((p ->> 'client_id')::uuid, p ->> 'topic', nullif(p ->> 'location', ''), p ->> 'message', p ->> 'name',
          nullif(p ->> 'phone', ''), nullif(p ->> 'email', ''), nullif(p ->> 'from_page', ''), now(), p_ip_hash)
  returning id into v_id;
  return jsonb_build_object('status', 'ok', 'id', v_id);
end $function$;

-- 보낼 문의 집기: 동시에 불려도 한 건은 한 번만, 하루 상한 안에서. 끝나지 않은 발송은 다음 시각에 다시 집힌다
create function public.contact_mail_claim(p_limit int default 5) returns setof public.contact_inquiries
language plpgsql security definer set search_path to 'public' as $function$
declare v_left int;
begin
  perform pg_advisory_xact_lock(hashtext('contact_mail_claim'));
  select s.daily_cap - (select count(*) from contact_inquiries
                         where sent_at > now() - interval '1 day' or (mail_status = 'sending' and next_try_at > now()))
    into v_left from contact_settings s where s.id = 1 and s.enabled;
  if coalesce(v_left, 0) <= 0 then return; end if;
  return query
    update contact_inquiries c set mail_status = 'sending', attempts = c.attempts + 1,
           next_try_at = now() + case when c.attempts < 2 then interval '10 minutes' when c.attempts < 5 then interval '1 hour' else interval '6 hours' end
     where c.id in (select d.id from contact_inquiries d where d.mail_status <> 'sent' and d.next_try_at <= now()
                     order by d.created_at limit least(p_limit, v_left))
    returning c.*;
end $function$;

-- 다시 보내기(10분마다): 보낼 것이 있을 때만 함수를 부른다
create function public.contact_mail_tick() returns bigint
language plpgsql security definer set search_path to 'public' as $function$
declare u text; rid bigint;
begin
  if not exists (select 1 from contact_inquiries where mail_status <> 'sent' and next_try_at <= now()) then return null; end if;
  select function_url into u from contact_settings where id = 1 and enabled;
  if u is null then return null; end if;
  select net.http_post(url := u, body := '{"action":"flush"}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 60000) into rid;
  return rid;
end $function$;

-- 보관 기간이 지난 문의 지우기 + 접속 암호값 비우기(매일)
create function public.contact_purge() returns int
language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  update contact_inquiries set ip_hash = null where ip_hash is not null and created_at < now() - interval '2 days';
  delete from contact_inquiries where created_at < now() - make_interval(days => (select keep_days from contact_settings where id = 1));
  get diagnostics n = row_count;
  return n;
end $function$;

revoke all on function public.contact_submit(jsonb, text), public.contact_mail_claim(int), public.contact_mail_tick(), public.contact_purge() from public, anon, authenticated, service_role;
grant execute on function public.contact_submit(jsonb, text), public.contact_mail_claim(int) to service_role;

insert into public.contact_settings (id, mail_to, from_address, from_name, origins, function_url) values
  (1, array['kwanboeng@naver.com'], 'contact@kwanboeng.com', '홈페이지 문의',
   array['https://kwanboeng.com', 'https://www.kwanboeng.com'],
   'https://pxtddjilxwomzfsjhmvn.supabase.co/functions/v1/contact-inquiry');

select cron.schedule('contact-mail', '*/10 * * * *', 'select public.contact_mail_tick()');
select cron.schedule('contact-purge', '40 18 * * *', 'select public.contact_purge()');   -- 03:40 KST
commit;
