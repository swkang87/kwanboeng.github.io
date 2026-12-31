-- 되돌리기: 함수만 없앤다(자료는 건드리지 않음). 화면은 config.js WORKLOG.AUTO_FROM 을 비우면 예전 방식으로 돌아간다.
drop function if exists public.worklog_days(date, date, uuid, text[], text[]);
