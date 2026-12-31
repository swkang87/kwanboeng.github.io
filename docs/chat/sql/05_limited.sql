-- 프로젝트 대화: 정해 둔 분류(app_settings.chat.limited = config CHAT.LIMITED_CATEGORIES)의 용역은
-- 권한 키 chat_limited(기본 관리자 + 관리팀)만 글쓰기. 읽기는 그대로 모든 직원. 업무 데이터는 바꾸지 않음.
-- 영향: 함수 perm_keys · chat_messages_before_ins 교체, chat_can_write 추가, app_settings.chat 에 키 하나. 되돌리기 = 06_limited_rollback.sql
create or replace function public.perm_keys()
returns text[] language sql immutable set search_path = public as $$
  select array['worklog_admin','perf','tax','payroll','payroll_bank','staff','account','system',
               'project_admin','project_manage','leave_approve','leave_admin',
               'worklog_all','worklog_history','supply_admin','notice','company_events',
               'letter_admin','docs_letter','docs_photo','docs_chaksu','docs_contract','letter_delete','letter_confirm',
               'project_no','contrib_admin','project_archive','bid','home_manage','leave_cert',
               'chat_limited']::text[]
$$;

create or replace function public.chat_can_write(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case when exists (
      select 1 from public.projects p, public.app_settings s
       where p.id = p_project and s.id = 1 and jsonb_typeof(s.chat -> 'limited') = 'array' and (s.chat -> 'limited') ? p.category)
    then coalesce(public.has_perm('chat_limited'), false) else true end
$$;
revoke all on function public.chat_can_write(uuid) from public, anon;
grant execute on function public.chat_can_write(uuid) to authenticated;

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
    if not public.chat_can_write(new.project_id) then
      raise exception '이 분류의 용역 대화는 권한이 있는 사람만 쓸 수 있습니다.' using errcode = '42501';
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

update public.app_settings set chat = chat || '{"limited":["기술지원"]}'::jsonb where id = 1 and chat is not null;
