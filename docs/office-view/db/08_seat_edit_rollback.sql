-- 07_seat_edit.sql 되돌리기(직원 연결은 그대로). 의자를 지우면 그 자리에 앉힌 직원은 「자리 미배정」으로 보인다 — 화면도 같이 되돌릴 때만.
begin;
update public.office_layouts o set layout = jsonb_set(o.layout, '{seats}', (
  select jsonb_agg(case when e.s->>'seatId' in ('E02','E03','E05','E06') then e.s || '{"chair":null}'
      when e.s->>'seatId' in ('E01','E07') then e.s - 'fixed' else e.s end order by e.o)
    from jsonb_array_elements(o.layout->'seats') with ordinality e(s, o))) where o.is_active and o.name = '본사';
do $$ begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'office_layouts') then
    alter publication supabase_realtime drop table public.office_layouts;
  end if;
end $$;
commit;
