-- 입찰관리 price-r2 — 되돌리기(분야 규칙·분류 칸을 스냅샷으로). 받은 결과·투찰 줄은 그대로 둔다(연구 자료).
-- ⚠ 이번에 새로 「ready」가 되어 그 뒤 결과를 받은 공고(status done)는 분류만 스냅샷 값으로 돌아가고 투찰 줄은 남는다.
begin;
create or replace function public.bid_res_field_of(p_title text, p_codes text[])
returns jsonb language sql stable security definer set search_path = public as $f$
  with t as (select replace(coalesce(p_title, ''), ' ', '') s),
  f as (
    select key, priority,
      (select k from unnest(keywords) k, t where position(replace(k, ' ', '') in t.s) > 0 limit 1) kw,
      (select c from unnest(coalesce(p_codes, '{}')) c where c = any (codes) or exists (select 1 from unnest(code_prefixes) p where c like p || '%') limit 1) cd,
      (select k from unnest(exclude_keywords) k, t where position(replace(k, ' ', '') in t.s) > 0 limit 1) ex
    from public.bid_res_fields where active
  ), hit as (select * from f where (kw is not null or cd is not null) and ex is null)
  select case when not exists (select 1 from hit) then jsonb_build_object('field', null, 'sub', '[]'::jsonb,
      'basis', (select '제외 낱말 「' || ex || '」(' || key || ')' from f where (kw is not null or cd is not null) and ex is not null order by priority limit 1))
    else (select jsonb_build_object(
      'field', p.key,
      'sub', coalesce((select jsonb_agg(h.key order by h.priority) from hit h where h.key <> p.key), '[]'::jsonb),
      'basis', case when p.kw is not null then '공고명 「' || p.kw || '」' else '업종 ' || p.cd end)
      from (select * from hit order by (kw is null), priority limit 1) p) end
$f$;
update public.bid_res_fields f set codes = b.codes, keywords = b.keywords, exclude_keywords = b.exclude_keywords, priority = b.priority, active = b.active
  from backup.price_r2_fields_20261215 b where b.key = f.key;
update public.bid_res_fields set active = false where key = 'ugsafety';   -- 새 분야는 지우지 않고 끔
update public.bid_res_notices n set field = b.field, sub_fields = b.sub_fields, field_basis = b.field_basis,
  status = case when n.status = 'done' then 'done' else b.status end, license_codes = b.license_codes
  from backup.price_r2_notices_cls_20261215 b where b.notice_no = n.notice_no;
update public.bid_res_notices set status = 'other', field = null where raw->>'added_by' = 'price-r2' and status <> 'done';
update public.bid_res_calls c set n = b.n from backup.price_r2_calls_20261215 b where b.day = c.day and b.op = c.op;
commit;
