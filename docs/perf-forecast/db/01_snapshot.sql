-- 적용 전 상태 확인(읽기만) · 2026-12-23 수금관리 「시스템 전 외주지급」
-- 적용 전: contracts 칸 9개(id · project_id · amount · memo · created_at · updated_at · start_date · prior_collected · expected_outsource), 정책 contracts_manage 1개, 트리거 money_log_trg 1개, 칸 단위 권한 없음
select count(*) n, sum(amount) amount, sum(prior_collected) prior_collected, sum(expected_outsource) expected_outsource from public.contracts;
