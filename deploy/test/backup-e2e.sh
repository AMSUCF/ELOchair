#!/usr/bin/env bash
# End-to-end check of the backup service against a real Postgres, in a throwaway Compose project:
# a scheduled dump, a manual dump, the retention policy, a restore, and a failure that shows;
# and, with a volume standing in for the app's, the copy of the files people add to proposals,
# how long a copy is kept, and putting files back.
#
#   deploy/test/backup-e2e.sh      needs Docker; takes about four minutes
#
# It works on a copy in a temporary directory, so deploy/.env and deploy/backups are not touched.
# BACKUP_E2E_PROJECT names the Compose project (default: elochair-backup-e2e).
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
project=${BACKUP_E2E_PROJECT:-elochair-backup-e2e}
work=$(mktemp -d)

step() { printf '\n== %s\n' "$*"; }
fail() {
  printf '\nFAILED: %s\n' "$*" >&2
  exit 1
}

cp "$root/deploy/docker-compose.yml" "$root/deploy/backup.sh" "$root/deploy/backup-retention.sh" \
  "$root/deploy/backup-files.sh" "$work/"
mkdir "$work/backups"
cat >"$work/.env" <<'ENV'
POSTGRES_PASSWORD=e2e-only-password
ELOCHAIR_DOMAIN=e2e.invalid
SECRET_KEY=e2e-only
BACKUP_KEEP_HOURLY=3
BACKUP_KEEP_DAILY=0
BACKUP_KEEP_WEEKLY=0
BACKUP_KEEP_MONTHLY=0
ENV
# Probe every 2 s instead of every minute, so the test does not wait on the healthcheck.
cat >"$work/fast.yml" <<'YAML'
services:
  backup:
    healthcheck:
      interval: 2s
      retries: 2
      start_period: 30s
YAML
# The fault: the backup directory cannot be written to. A dump is due every minute, and the
# service must report unhealthy once the newest dump is more than a minute old.
cat >"$work/readonly.yml" <<'YAML'
services:
  backup:
    environment:
      BACKUP_INTERVAL_MINUTES: "1"
      BACKUP_MAX_AGE_MINUTES: "1"
    volumes:
      - ./backups:/backups:ro
YAML

compose() { docker compose -p "$project" -f "$work/docker-compose.yml" -f "$work/fast.yml" "$@"; }
sql() { compose exec -T db psql -U elochair -v ON_ERROR_STOP=1 -At -d "${2:-elochair}" -c "$1"; }
dumps() { find "$work/backups" -maxdepth 1 -type f -name 'elochair-*.dump' | sort; }
# The volume the app keeps proposals' files in, written as the app would (the one service that
# has it writable is restore-files; the app itself is not started here).
in_files() { compose run --rm -T --entrypoint bash restore-files -c "$1"; }
copies() { find "$work/backups/files" -maxdepth 1 -type f 2>/dev/null | sed 's|.*/||' | sort | tr '\n' ' '; }
listed_somewhere() { cat "$work"/backups/elochair-*.files 2>/dev/null | grep -qx "$1"; }
health() { docker inspect -f '{{.State.Health.Status}}' "$(compose ps -q backup)"; }
wait_for_health() {
  local want=$1 seconds=$2 i
  for ((i = 0; i < seconds; i++)); do
    if [ "$(health)" = "$want" ]; then return 0; fi
    sleep 1
  done
  fail "the backup service did not become $want within $seconds s (it is $(health))"
}
retention() { # hourly daily weekly monthly mode, names on standard input
  BACKUP_KEEP_HOURLY=$1 BACKUP_KEEP_DAILY=$2 BACKUP_KEEP_WEEKLY=$3 BACKUP_KEEP_MONTHLY=$4 \
    sh "$work/backup-retention.sh" "$5"
}
retention_in() { # image hourly daily weekly monthly mode, names on standard input
  docker run --rm -i --entrypoint sh -v "$work/backup-retention.sh:/backup-retention.sh:ro" \
    -e BACKUP_KEEP_HOURLY="$2" -e BACKUP_KEEP_DAILY="$3" -e BACKUP_KEEP_WEEKLY="$4" \
    -e BACKUP_KEEP_MONTHLY="$5" "$1" /backup-retention.sh "$6"
}

cleanup() {
  if [ "$?" -ne 0 ]; then compose logs --tail=40 db backup >&2 || true; fi
  compose down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$work" 2>/dev/null || true
}
trap cleanup EXIT

step "The retention policy gives the same answer under dash and mawk, under busybox, and here"
names=$(awk 'BEGIN {
  # A dump every hour for 70 days across a year end, with a burst of extra dumps now and then.
  split("31 28 31 30 31 30 31 31 30 31 30 31", len, " ")
  y = 2026; m = 11; d = 20; h = 0
  for (i = 0; i < 70 * 24; i++) {
    printf "elochair-%04d%02d%02dT%02d0000Z.dump\n", y, m, d, h
    if (i % 37 == 0) for (x = 1; x <= 3; x++) printf "elochair-%04d%02d%02dT%02d%02d00Z.dump\n", y, m, d, h, x * 13
    if (++h == 24) { h = 0; if (++d > len[m]) { d = 1; if (++m > 12) { m = 1; y++ } } }
  }
  print "elochair-manual.dump"; print "elochair-20270101T000000Z.dump.partial"; print "notes.txt"
}')
total=$(printf '%s\n' "$names" | grep -c 'Z\.dump$')
for settings in "48 14 8 12" "3 2 2 2" "5 0 0 0" "0 0 3 0" "0 0 0 0"; do
  read -r hourly daily weekly monthly <<<"$settings"
  for mode in keep prune; do
    expected=$(printf '%s\n' "$names" | retention "$hourly" "$daily" "$weekly" "$monthly" "$mode")
    [ -n "$expected" ] || fail "the retention script printed nothing here ($settings, $mode)"
    for image in postgres:16 rclone/rclone; do
      actual=$(printf '%s\n' "$names" | retention_in "$image" "$hourly" "$daily" "$weekly" "$monthly" "$mode")
      [ "$actual" = "$expected" ] || fail "$image disagrees on '$mode' with settings $settings"
    done
    if [ "$mode" = keep ]; then staying=$(printf '%s\n' "$expected" | wc -l); fi
  done
  bound=$((hourly + daily + weekly + monthly))
  [ "$staying" -le $((bound > 0 ? bound : 1)) ] || fail "$staying dumps stay with settings $settings: more than their sum"
  echo "ok   hourly/daily/weekly/monthly $settings: $staying of $total dumps stay"
done
for image in postgres:16 rclone/rclone; do
  if out=$(printf '%s\n' "$names" | retention_in "$image" 48 many 8 12 prune 2>/dev/null); then
    fail "$image accepted an invalid setting"
  fi
  [ -z "$out" ] || fail "$image printed names to delete despite an invalid setting"
done
echo "ok   an invalid setting prints nothing and fails, in both images"

step "Starting db and backup: the first dump is taken without being asked for"
compose up -d --wait db backup
[ "$(dumps | wc -l)" -eq 1 ] || fail "expected one dump after start, found: $(dumps)"
first=$(dumps)
[[ ${first##*/} =~ ^elochair-[0-9]{8}T[0-9]{6}Z\.dump$ ]] || fail "unexpected dump name: $first"
[ -n "$(find "$first" -perm 600 -user "$(id -u)")" ] || fail "the dump is not private to the directory's owner: $(ls -ln "$first")"
[ -n "$(find "$work/backups" -maxdepth 0 -perm 700)" ] || fail "the backup directory is not private: $(ls -lnd "$work/backups")"
[ -z "$(find "$work/backups" -name '*.partial')" ] || fail "a .partial file was left behind"
echo "ok   ${first##*/}, mode 600, owned by uid $(id -u)"

step "The files people added to proposals are copied right after a dump, with a list of them"
[ -f "${first%.dump}.files" ] || fail "the first dump has no list of its files"
[ ! -s "${first%.dump}.files" ] || fail "the list of an empty volume is not empty"
compose run --rm -T backup healthy | grep -q "with its 0 files" || fail "the health check does not say the dump has its files"
a=00000000000000000000000000000a11.png
b=00000000000000000000000000000b22.jpg
# Two files as the app names them, belonging to the app's user; and what is not one: another
# name, a file still being written, a link named like a file, a directory named like one.
in_files "chown 1000:1000 /files && cd /files && printf 'picture a' > $a && printf 'picture b' > $b &&
  printf 'not ours' > notes.txt && printf 'half' > tmp-00000000000000000000000000000c33 &&
  ln -s /etc/passwd 00000000000000000000000000000d44.png && mkdir 00000000000000000000000000000e55.webp &&
  chown -h 1000:1000 ./* && chmod 644 $a $b"
sleep 1
compose run --rm -T backup now >/dev/null
newest=$(dumps | tail -n 1)
[ "$(copies)" = "$a $b " ] || fail "expected copies of the two files and nothing else, found: $(copies)"
[ "$(sort "${newest%.dump}.files" | tr '\n' ' ')" = "$a $b " ] || fail "the list does not name the two files: $(cat "${newest%.dump}.files")"
[ "$(cat "$work/backups/files/$a")" = "picture a" ] || fail "the copy is not the file"
[ -n "$(find "$work/backups/files/$a" -perm 600 -user "$(id -u)")" ] || fail "the copy is not private to the directory's owner"
[ -n "$(find "$work/backups/files" -maxdepth 0 -perm 700)" ] || fail "the directory of copies is not private"
compose run --rm -T backup healthy | grep -q "with its 2 files" || fail "the health check does not count the files"
compose run --rm -T backup list | head -n 1 | grep -q "  2 files$" || fail "the list of dumps does not say how many files the newest names"
if compose exec -T backup sh -c 'touch /files/written-by-the-backup' 2>/dev/null; then
  fail "the backup service can write to the app's files"
fi
echo "ok   two files copied and listed; other names, a link and an unfinished file are left out"

step "A copy is kept for as long as a dump names it, and no longer"
in_files "rm /files/$a"
sleep 1
compose run --rm -T backup now >/dev/null
[ -e "$work/backups/files/$b" ] || fail "the copy of a file that is still there was removed"
if listed_somewhere "$a"; then
  # This test ran across the top of an hour: the dump from before the removal is still kept.
  [ -e "$work/backups/files/$a" ] || fail "a copy was removed while a dump still names it"
else
  [ ! -e "$work/backups/files/$a" ] || fail "a copy that no dump names any more was kept"
fi
for list in "$work"/backups/elochair-*.files; do
  [ -e "${list%.files}.dump" ] || fail "a list outlived its dump: $list"
done
compose run --rm -T backup healthy >/dev/null || fail "unhealthy after a file was removed"
echo "ok   the removed file's copy goes with the last dump that names it"

step "Putting files back: what the volume lacks, from the copies, and nothing else"
in_files "rm /files/$b && printf 'added since' > /files/00000000000000000000000000000f66.png"
compose run --rm -T restore-files latest | tee "$work/restore-files.log"
grep -q "put back 1 files" "$work/restore-files.log" || fail "restore-files did not say it put one file back"
[ "$(in_files "cat /files/$b")" = "picture b" ] || fail "the file was not put back"
[ "$(in_files "stat -c '%u:%g %a' /files/$b")" = "1000:1000 644" ] || fail "the file put back is not the app's: $(in_files "stat -c '%u:%g %a' /files/$b")"
[ "$(in_files "cat /files/00000000000000000000000000000f66.png")" = "added since" ] || fail "a file that was there was touched"
[ -z "$(in_files "ls /files | grep '^tmp-0000000000000000000000000000.b22' || true")" ] || fail "an unfinished file was left behind"
# A second time there is nothing to do; and a copy that is missing is said, and fails.
compose run --rm -T restore-files latest | grep -q "put back 0 files" || fail "a second run put files back again"
in_files "rm /files/$b"
mv "$work/backups/files/$b" "$work/backups/files/$b.away"
if compose run --rm -T restore-files latest >"$work/restore-files.log" 2>&1; then
  fail "restore-files succeeded although a copy is missing"
fi
grep -q "the copy of $b is missing" "$work/restore-files.log" || fail "the missing copy was not named"
mv "$work/backups/files/$b.away" "$work/backups/files/$b"
compose run --rm -T backup healthy >/dev/null || fail "unhealthy with every copy in place"
echo "ok   one file put back as the app's own; a missing copy is named"

step "Loading the real schema and some rows"
for migration in "$root"/apps/server/drizzle/*.sql; do
  compose exec -T db psql -U elochair -d elochair -v ON_ERROR_STOP=1 -q <"$migration"
done
sql "INSERT INTO people (email, display_name) VALUES ('before@example.org', 'Before the dump');
     INSERT INTO audit_log (actor_kind, action) VALUES ('system', 'e2e.before');" >/dev/null

step "A manual backup, as before an upgrade"
sleep 1
compose run --rm -T backup now
good=$(dumps | tail -n 1)
[ "$good" != "$first" ] || fail "the manual backup wrote no new dump"

step "Later changes that the restore must undo, one of them a table from a later migration"
sql "INSERT INTO people (email) VALUES ('after@example.org');
     INSERT INTO audit_log (actor_kind, action) VALUES ('system', 'e2e.after');
     CREATE TABLE from_a_later_migration (id int);" >/dev/null

step "Restoring into a spare database leaves the live one alone"
# From a copy under a name of its own, made on the host without root: the way to keep a dump for good.
cp "$good" "$work/backups/before-upgrade.dump"
compose run --rm -T backup restore --into elochair_drill before-upgrade.dump
[ "$(sql "SELECT count(*) FROM people" elochair_drill)" = 1 ] || fail "the spare database does not hold the dump"
[ "$(sql "SELECT count(*) FROM people")" = 2 ] || fail "restoring into a spare database touched the live one"
sql "DROP DATABASE elochair_drill" postgres >/dev/null

step "Restoring for real, while a client is still connected"
compose exec -T db psql -U elochair -d elochair -c "SELECT pg_sleep(300)" >/dev/null 2>&1 &
sleep 2
compose run --rm -T backup restore "${good##*/}"
[ "$(sql "SELECT string_agg(email, ',') FROM people")" = "before@example.org" ] || fail "people were not restored"
[ "$(sql "SELECT string_agg(action, ',') FROM audit_log")" = "e2e.before" ] || fail "the audit log was not restored"
[ "$(sql "SELECT to_regclass('from_a_later_migration') IS NULL")" = t ] || fail "a table from after the dump survived the restore"
if sql "DELETE FROM audit_log" >/dev/null 2>&1; then fail "the audit log lost its append-only trigger"; fi
previous=$(sql "SELECT datname FROM pg_database WHERE datname LIKE 'elochair_before_restore_%'" postgres)
[ -n "$previous" ] || fail "the previous database was not kept"
[ "$(sql "SELECT count(*) FROM people" "$previous")" = 2 ] || fail "the kept database is not the one from before the restore"
echo "ok   restored; the database as it was is kept as $previous"

step "Retention: with BACKUP_KEEP_HOURLY=3 and the other tiers off, three hours of dumps stay"
for _ in 1 2 3; do
  sleep 1
  compose run --rm -T backup now >/dev/null
done
# One per clock hour: one dump, or two if this test happened to run across the top of an hour.
[ "$(dumps | wc -l)" -le 2 ] || fail "dumps taken minutes apart should leave one per hour: $(dumps)"
[ "$(dumps | tail -n 1)" != "$good" ] || fail "the newest dump did not stay"
echo "ok   five dumps within minutes, $(dumps | wc -l) kept: the hourly tier keeps one per hour"
: >"$work/backups/elochair-20200101T000000Z.dump"
: >"$work/backups/elochair-20200101T010000Z.dump"
: >"$work/backups/elochair-20200101T020000Z.dump"
: >"$work/backups/elochair-20200101T030000Z.dump"
: >"$work/backups/keep-me-before-upgrade.dump"
sleep 1
compose run --rm -T backup now >/dev/null
[ "$(dumps | wc -l)" -eq 3 ] || fail "expected the newest three hours to stay: $(dumps)"
if [ -e "$work/backups/elochair-20200101T000000Z.dump" ] || [ -e "$work/backups/elochair-20200101T010000Z.dump" ]; then
  fail "the oldest dumps were not pruned"
fi
if [ ! -e "$work/backups/keep-me-before-upgrade.dump" ] || [ ! -e "$work/backups/before-upgrade.dump" ]; then
  fail "a file that is not one of ours was deleted"
fi
echo "ok   three stay, and a file with another name is left alone"

step "A fault: the backup directory becomes read-only"
compose -f "$work/readonly.yml" up -d backup
before=$(dumps)
wait_for_health unhealthy 150
[ "$(docker inspect -f '{{.State.Status}}' "$(compose ps -q backup)")" = running ] || fail "the backup service stopped instead of carrying on"
for ((i = 0; i < 90; i++)); do
  if compose logs backup | grep -q "FAILED"; then break; fi
  sleep 1
done
compose logs backup | grep -q "FAILED" || fail "the failed dump was not logged"
[ "$(dumps)" = "$before" ] || fail "the set of dumps changed while the directory was read-only"
echo "ok   unhealthy, still running, and the failure is in the log:"
compose logs backup | grep "FAILED" | tail -n 1

step "The fault is fixed: backups resume on their own"
BACKUP_INTERVAL_MINUTES=1 compose up -d --wait backup
for ((i = 0; i < 30; i++)); do
  if [ "$(dumps | tail -n 1)" != "$(printf '%s\n' "$before" | tail -n 1)" ]; then break; fi
  sleep 1
done
[ "$(dumps | tail -n 1)" != "$(printf '%s\n' "$before" | tail -n 1)" ] || fail "no new dump after the fault was fixed"
echo "ok   healthy again with $(basename "$(dumps | tail -n 1)")"

printf '\nAll backup checks passed.\n'
