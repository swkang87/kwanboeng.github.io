-- 되돌리기. 표 두 개에 정리한 기록이 쌓인 뒤에는 데이터가 함께 없어지므로 승우 결정이 있어야 한다(대화 원문은 그대로).
-- 기록을 남긴 채 끄기만 하려면 config TIMELINE.ENABLED = false.
begin;
drop trigger if exists chat_messages_timeline_trg on public.chat_messages;
drop function if exists public.timeline_on_chat(), public.timeline_update(uuid, date, date, text, text, uuid[], text, boolean),
  public.timeline_staff(), public.timeline_person(uuid, int), public.timeline_project(uuid),
  public.timeline_names(uuid[], text), public.timeline_can_edit(uuid);
drop table if exists public.project_timeline_skips, public.project_timeline;
commit;
