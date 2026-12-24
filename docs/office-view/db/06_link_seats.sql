-- 자리 ↔ 직원 연결. 저장소는 공개라 이름을 적지 않는다 — 운영 DB 에서 실행할 때만 아래 values 의 「이름」을 채우고, 채운 파일은 저장하지 않는다.
-- 이름이 재직 직원 한 명과 정확히 맞지 않는 자리가 하나라도 있으면 전부 취소된다. 다시 돌려도 된다(사람이 바뀔 때도 이것으로).
do $$
declare bad text;
begin
  create temp table _seat (seat_id text primary key, nm text not null, uid uuid) on commit drop;
  insert into _seat (seat_id, nm) values
    ('S01', '이름'), ('S02', '이름'), ('S03', '이름'), ('S04', '이름'), ('S05', '이름'),
    ('S06', '이름'), ('S07', '이름'), ('S08', '이름'), ('S09', '이름'), ('S10', '이름');
  update _seat s set uid = (select (array_agg(u.id))[1] from public.users u where u.name = s.nm and public.staff_status_target_ok(u.id) having count(*) = 1) where true;
  select string_agg(seat_id, ', ') into bad from _seat where uid is null;
  if bad is not null then raise exception '직원 한 명과 맞지 않는 자리: %', bad; end if;
  update public.office_layouts o set layout = jsonb_set(o.layout, '{seats}', (
    select jsonb_agg(e.s || jsonb_build_object('userId', t.uid) order by e.o)
      from jsonb_array_elements(o.layout->'seats') with ordinality e(s, o) left join _seat t on t.seat_id = e.s->>'seatId')) where o.is_active;
end $$;
