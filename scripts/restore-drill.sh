#!/usr/bin/env bash
# Backup and restore drill on a throwaway PostgreSQL cluster: build the schema, add data, dump it,
# restore into an empty database, and check that rows, security rules and tenant isolation survived.
# Run this before every pilot and after changing the database layout. It never touches a real database.
set -euo pipefail
BIN=${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}
[ -x "$BIN/initdb" ] || { echo "PostgreSQL server tools not found (set PG_BIN to the folder holding initdb)"; exit 2; }
DIR=$(mktemp -d)
PORT=${PG_PORT:-55433}
run() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$DIR"
run "$BIN/initdb -D $DIR/data -U postgres --auth=trust" >/dev/null
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log -w start" >/dev/null
trap 'run "$BIN/pg_ctl -D $DIR/data -m immediate stop" >/dev/null; rm -rf "$DIR"' EXIT
URL="postgres://postgres@127.0.0.1:$PORT"
psql_() { psql -v ON_ERROR_STOP=1 -qAt "$URL/$1" -c "$2"; }

psql_ postgres "create database source"
psql -v ON_ERROR_STOP=1 -q "$URL/source" -f tests/db/supabase-shim.sql >/dev/null
for f in $(ls supabase/migrations/*.sql | sort); do psql -v ON_ERROR_STOP=1 -q "$URL/source" -f "$f" >/dev/null; done

psql -v ON_ERROR_STOP=1 -q "$URL/source" >/dev/null <<'SQL'
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1', 'a@example.com', now()), ('00000000-0000-0000-0000-0000000000b1', 'b@example.com', now());
begin; set local role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select public.create_business('Drill Cooling', 'Owner A', 'Main');
insert into customers (business_id, name, phone) select id, 'Drill customer', '+919876543210' from businesses where name = 'Drill Cooling'; commit;
begin; set local role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
select public.create_business('Other Business', 'Owner B', 'Main'); commit;
SQL

echo "Dumping..."
"$BIN/pg_dump" -Fc -h 127.0.0.1 -p "$PORT" -U postgres source > "$DIR/backup.dump"
psql_ postgres "create database restored"
echo "Restoring into an empty database..."
"$BIN/pg_restore" -h 127.0.0.1 -p "$PORT" -U postgres -d restored --no-owner --exit-on-error "$DIR/backup.dump" 2>"$DIR/restore.err" || { cat "$DIR/restore.err"; echo "RESTORE FAILED"; exit 1; }

fail=0
check() { local name=$1 want=$2 got=$3; if [ "$want" = "$got" ]; then echo "PASS  $name ($got)"; else echo "FAIL  $name: source=$want restored=$got"; fail=1; fi; }
for t in businesses memberships customers audit_logs; do
  check "rows in $t" "$(psql_ source "select count(*) from public.$t")" "$(psql_ restored "select count(*) from public.$t")"
done
check "tables without row level security" "0" "$(psql_ restored "select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity")"
check "policies" "$(psql_ source "select count(*) from pg_policies where schemaname = 'public'")" "$(psql_ restored "select count(*) from pg_policies where schemaname = 'public'")"
check "functions" "$(psql_ source "select count(*) from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace)")" "$(psql_ restored "select count(*) from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace)")"
iso=$(psql -v ON_ERROR_STOP=1 -qAt "$URL/restored" <<'SQL'
begin; set local role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
select count(*) from public.customers; rollback;
SQL
)
check "other business sees none of the restored customers" "0" "$(echo "$iso" | grep -E "^[0-9]+$" | tail -1)"
own=$(psql -v ON_ERROR_STOP=1 -qAt "$URL/restored" <<'SQL'
begin; set local role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select count(*) from public.customers; rollback;
SQL
)
check "owner sees their own restored customer" "1" "$(echo "$own" | grep -E "^[0-9]+$" | tail -1)"
[ $fail = 0 ] && echo "RESTORE DRILL PASSED" || { echo "RESTORE DRILL FAILED"; exit 1; }
