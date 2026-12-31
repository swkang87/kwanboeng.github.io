-- 05_limited.sql 되돌리기(적용 전 정의 그대로)
create or replace function public.chat_messages_before_ins()
returns trigger language plpgsql set search_path = public as $$
declare v_me uuid;
begin
  if current_user in ('authenticated', 'anon') then
    if new.kind is null or new.kind not in ('text', 'file') then
      raise exception '시스템 소식은 직접 쓸 수 없습니다.' using errcode = '42501';
    end if;
    v_me := public.get_my_user_id();
    if v_me is null or not public.is_internal_staff() then
      raise exception '프로젝트 대화는 직원만 쓸 수 있습니다.' using errcode = '42501';
    end if;
    new.author_id := v_me;
    new.author_name := public.chat_my_name();
    new.body := btrim(regexp_replace(coalesce(new.body, ''), E'\r\n?', E'\n', 'g'), E' \t\n');
    if char_length(new.body) > 4000 then raise exception '메시지는 4000자까지 쓸 수 있습니다.' using errcode = '22023'; end if;
    if new.kind = 'text' then
      if new.body = '' then raise exception '내용을 입력해 주세요.' using errcode = '22023'; end if;
      new.attachments := '[]'::jsonb;
    else
      new.attachments := public.chat_attach_clean(new.attachments);
      if jsonb_array_length(new.attachments) = 0 then raise exception '첨부할 파일이 없습니다.' using errcode = '22023'; end if;
    end if;
    if new.reply_to is not null and not exists (
         select 1 from public.chat_messages c where c.id = new.reply_to and c.project_id = new.project_id) then
      raise exception '답장할 메시지를 찾을 수 없습니다.' using errcode = '22023';
    end if;
    new.mentions := public.chat_mentions_clean(new.mentions);
    new.sys_type := null; new.sys_data := null; new.edited_at := null;
    new.deleted := false; new.deleted_at := null; new.deleted_by := null;
    perform public.chat_join(new.project_id, v_me);   -- 참여인원 추가(그 소식 줄이 이 글보다 앞에 오도록 시각은 아래에서)
    new.created_at := clock_timestamp();
  else
    if new.kind = 'system' then new.author_id := null; new.author_name := null; end if;
    new.created_at := coalesce(new.created_at, clock_timestamp());
  end if;
  return new;
end $$;

create or replace function public.perm_keys()
returns text[] language sql immutable set search_path = public as $$
  select array['worklog_admin','perf','tax','payroll','payroll_bank','staff','account','system',
               'project_admin','project_manage','leave_approve','leave_admin',
               'worklog_all','worklog_history','supply_admin','notice','company_events',
               'letter_admin','docs_letter','docs_photo','docs_chaksu','docs_contract','letter_delete','letter_confirm',
               'project_no','contrib_admin','project_archive','bid','home_manage','leave_cert']::text[]
$$;

drop function if exists public.chat_can_write(uuid);
update public.app_settings set chat = chat - 'limited' where id = 1 and chat is not null;
