-- 되돌리기: 화면을 먼저 v2.52.0 으로 되돌린 뒤 실행. 이 칸에 입력한 값은 사라지므로(변경 기록 change_logs 에는 남음) 승우 확인 뒤에만.
begin;
alter table public.contracts drop column prior_outsource;
notify pgrst, 'reload schema';
commit;
