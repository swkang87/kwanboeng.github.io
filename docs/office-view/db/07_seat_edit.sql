-- 「자리배치」 메뉴(2026-12-29) — 의자 없던 빈 책상 4개에 의자, 고정석(fixed — 자리 옮기기 대상 아님) 2개, 저장하면 다른 화면도 바로 다시 읽게 Realtime 발행.
-- 영향: office_layouts 사용 중인 한 줄의 seats 6칸만(직원 연결은 안 건드림) · supabase_realtime 발행에 표 하나. 되돌리기 = 08_seat_edit_rollback.sql. 다시 돌려도 된다.
begin;
update public.office_layouts o set layout = jsonb_set(o.layout, '{seats}', (
  select jsonb_agg(case e.s->>'seatId'
      when 'E02' then e.s || '{"chair":[8.25,3.4]}' when 'E03' then e.s || '{"chair":[9.45,5.4]}'
      when 'E05' then e.s || '{"chair":[18.9,3.8]}' when 'E06' then e.s || '{"chair":[18.9,5.4]}'
      when 'E01' then e.s || '{"fixed":true}'       when 'E07' then e.s || '{"fixed":true}'
      else e.s end order by e.o)
    from jsonb_array_elements(o.layout->'seats') with ordinality e(s, o))) where o.is_active and o.name = '본사';
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'office_layouts') then
    alter publication supabase_realtime add table public.office_layouts;
  end if;
end $$;
commit;
