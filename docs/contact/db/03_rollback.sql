-- 홈페이지 문의하기 — 되돌리기. 받은 문의(표 2개)와 첨부 보관함 contact-files 는 지우지 않고 남긴다. 표까지 지우려면 승우 결정이 필요하다.
-- 잠깐 멈추기만 할 때: update public.contact_settings set enabled = false where id = 1;  (화면은 전화 안내로 바뀜)
begin;
select cron.unschedule(jobid) from cron.job where jobname in ('contact-mail', 'contact-purge');
drop function if exists public.contact_mail_tick();
drop function if exists public.contact_purge();
drop function if exists public.contact_files_due(int);
drop function if exists public.contact_mail_claim(int);
drop function if exists public.contact_submit(jsonb, text);
commit;
