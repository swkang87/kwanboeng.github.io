#!/bin/bash
# 로컬 Postgres 를 잠깐 띄워 SQL 을 시험한다(운영 DB 접속 없음). 사용: bash docs/timeline/test/run_db.sh
set -e
S="$(cd "$(dirname "$0")/../sql" && pwd)"; B=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=$(mktemp -d); P=55439
cp "$S"/*.sql "$D"/; mkdir "$D/db"; RUN=""
if [ "$(id -u)" = 0 ]; then chown -R postgres "$D"; RUN="runuser -u postgres --"; fi
cd "$D"
$RUN "$B/initdb" -D "$D/db" -A trust -U postgres --locale=C.UTF-8 -E UTF8 >/dev/null
$RUN "$B/pg_ctl" -D "$D/db" -o "-p $P -k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
trap '$RUN "$B/pg_ctl" -D "$D/db" -m fast stop >/dev/null; rm -rf "$D"' EXIT
Q="psql -h $D -p $P -U postgres -X -q -At -v ON_ERROR_STOP=1"
$Q -f 04_local_stub.sql; $Q -f 02_apply.sql; $Q -f 04_test.sql | grep -v '^$'
$Q -f 03_rollback.sql; echo "되돌린 뒤(0|0|0): $($Q -f 01_snapshot.sql)"
$Q -f 02_apply.sql && echo "다시 적용 OK"
$Q -c "create database away"; Q="$Q -d away"
$Q -f 04_local_stub.sql
$Q -f 02_apply.sql; $Q -f 05_away.sql; $Q -f 07_away_test.sql | grep -v '^$'
$Q -f 06_away_rollback.sql; $Q -f 05_away.sql && echo "출장·휴가 되돌리기 → 다시 적용 OK"
$Q -c "create database day"; Q="${Q% -d away} -d day"
$Q -f 04_local_stub.sql; $Q -f 02_apply.sql; $Q -f 05_away.sql; $Q -f 08_day.sql; $Q -f 10_day_test.sql | grep -v '^$'
$Q -f 09_day_rollback.sql; $Q -f 08_day.sql && echo "날짜별 되돌리기 → 다시 적용 OK"
