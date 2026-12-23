-- 영향 범위: public.contracts 에 칸 하나 추가(기존 행 = 0). 정책·권한·트리거·다른 칸은 그대로.
-- prior_outsource = 시스템을 쓰기 전에 이미 지급한 외주비(기수금 prior_collected 의 짝). 변경 기록은 기존 money_log_trg 가 행 전체로 남긴다.
begin;
alter table public.contracts add column prior_outsource bigint not null default 0 check (prior_outsource >= 0);
comment on column public.contracts.prior_outsource is '시스템 전 외주지급(원) — 지급할 외주비에서만 빼고 그해 지급·순수익·실적에는 넣지 않음';
notify pgrst, 'reload schema';
commit;
