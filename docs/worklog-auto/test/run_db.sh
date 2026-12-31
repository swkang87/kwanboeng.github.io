#!/bin/bash
# 로컬 Postgres 를 잠깐 띄워 SQL 을 시험한다(운영 DB 접속 없음). 사용: bash docs/worklog-auto/test/run_db.sh
set -e
S="$(cd "$(dirname "$0")/../sql" && pwd)"; T="$(cd "$S/../../timeline/sql" && pwd)"; B=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=$(mktemp -d); P=55441
mkdir "$D/w" "$D/t" "$D/db"; cp "$S"/*.sql "$D/w/"; cp "$T"/*.sql "$D/t/"; RUN=""
if [ "$(id -u)" = 0 ]; then chown -R postgres "$D"; RUN="runuser -u postgres --"; fi
cd "$D"
$RUN "$B/initdb" -D "$D/db" -A trust -U postgres --locale=C.UTF-8 -E UTF8 >/dev/null
$RUN "$B/pg_ctl" -D "$D/db" -o "-p $P -k $D -c listen_addresses='' -c timezone=UTC" -l "$D/log" -w start >/dev/null
trap '$RUN "$B/pg_ctl" -D "$D/db" -m fast stop >/dev/null; rm -rf "$D"' EXIT
Q="psql -h $D -p $P -U postgres -X -q -At -v ON_ERROR_STOP=1"
$Q -f t/04_local_stub.sql; $Q -f w/04_local_stub.sql; $Q -f t/02_apply.sql; $Q -f t/05_away.sql
echo "적용 전(0): $($Q -f w/01_snapshot.sql)"
$Q -f w/02_apply.sql; $Q -f w/05_test.sql | grep -v '^$'
$Q -f w/03_rollback.sql; echo "되돌린 뒤(0): $($Q -f w/01_snapshot.sql)"
$Q -f w/02_apply.sql && echo "다시 적용 OK"
