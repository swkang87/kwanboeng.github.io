-- 입찰관리 price-r5 — 계열사 그룹 표 bid_res_firm_groups(새 표)
-- 영향 범위: 새 표 하나 + 정책 3개(보기 · 넣기 · 고치기 = has_perm('bid')) + 바뀐 시각 트리거. 기존 표·함수·화면 변경 없음.
-- 한 줄 = 업체 하나(사업자번호로 확정). grp = 그룹 코드(K1…), grp_label = 그룹 이름(데이터), source = 누가 알려 줌('승우' 등).
-- 삭제 정책 없음 — 빼려면 active = false. 사업자번호를 모르는 업체(결과 자료에 없음)는 bizno 비우고 active false + note.
-- 첫 값(업체 실명 · 사업자번호)은 저장소 밖 security-fix/price-r5/05_seed.sql (공개 저장소에 경쟁사 실명을 쓰지 않음).
begin;
create table if not exists public.bid_res_firm_groups (
  id bigint generated always as identity primary key,
  grp text not null check (grp ~ '^[A-Za-z0-9_-]{1,20}$'),
  grp_label text,
  bizno text check (bizno is null or bizno ~ '^[0-9]{10}$'),
  name text not null check (length(name) between 1 and 100),
  source text not null default '승우' check (length(source) between 1 and 30),
  note text check (note is null or length(note) <= 300),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create unique index if not exists bid_res_firm_groups_bizno_uq on public.bid_res_firm_groups (bizno) where bizno is not null;
create index if not exists bid_res_firm_groups_grp_idx on public.bid_res_firm_groups (grp);

create or replace function public.bid_res_firm_groups_touch() returns trigger
language plpgsql security definer set search_path = public as $f$
begin
  new.updated_at := now();
  new.updated_by := public.get_my_user_id();
  return new;
end $f$;
drop trigger if exists bid_res_firm_groups_touch_trg on public.bid_res_firm_groups;
create trigger bid_res_firm_groups_touch_trg before insert or update on public.bid_res_firm_groups
  for each row execute function public.bid_res_firm_groups_touch();

alter table public.bid_res_firm_groups enable row level security;
revoke all on public.bid_res_firm_groups from anon, authenticated;
grant select, insert, update on public.bid_res_firm_groups to authenticated;
create policy bid_res_firm_groups_select on public.bid_res_firm_groups for select to authenticated using ((select public.has_perm('bid')));
create policy bid_res_firm_groups_insert on public.bid_res_firm_groups for insert to authenticated with check ((select public.has_perm('bid')));
create policy bid_res_firm_groups_update on public.bid_res_firm_groups for update to authenticated using ((select public.has_perm('bid'))) with check ((select public.has_perm('bid')));
commit;
