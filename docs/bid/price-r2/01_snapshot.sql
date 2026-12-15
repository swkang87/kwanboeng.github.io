-- 입찰관리 price-r2 — 적용 전 스냅샷(백업 표 만들기만, 실제 표는 바꾸지 않음)
-- 분야 규칙 4줄 + 공고 분류 칸(공고번호·분야·부 분야·근거·상태·면허 코드) 전부
create table if not exists backup.price_r2_fields_20261215 as select * from public.bid_res_fields;
create table if not exists backup.price_r2_notices_cls_20261215 as
  select notice_no, field, sub_fields, field_basis, status, license_codes from public.bid_res_notices;
create table if not exists backup.price_r2_calls_20261215 as select * from public.bid_res_calls;
select (select count(*) from backup.price_r2_fields_20261215) f, (select count(*) from backup.price_r2_notices_cls_20261215) n;
