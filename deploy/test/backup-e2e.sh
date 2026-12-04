#!/usr/bin/env bash
# End-to-end check of the backup service against a real Postgres, in a throwaway Compose project:
# a scheduled dump, a manual dump, the retention policy, a restore, and a failure that shows;
# and, with the real table of files and a volume standing in for the app's, that a backup is a
# dump together with the files its rows name: which files are copied, how long a copy is kept,
# what a failed copy leaves behind, setting a backup aside, and putting files back; and that
# each copy is held to the SHA-256 its row has (kept beside the list, in its .sha256): when it
# is made, by `verify`, by the service's check of every copy once a day, and before anything
# is put back; that a copy that is there is never replaced; and that what a check finds wrong
# is on record until it is settled.
#
#   deploy/test/backup-e2e.sh      needs Docker; takes about five minutes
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
# Whether a scheduled backup that is still kept names a file.
listed_somewhere() { cat "$work"/backups/elochair-*.files 2>/dev/null | grep -q "^$1 "; }
small() { printf '%s-small.webp' "${1%%.*}"; }
# The SHA-256 of some text, as the app records it of a file that holds that text.
sum() { printf '%s' "$1" | sha256sum | cut -d' ' -f1; }
# A row of the real table of files, as the app writes one: the file's name, its size, and the
# SHA-256 of the picture and of its small copy (given as what the two files hold; without
# them the row has none, as a row written by a version of the app from before them). What
# the picture is said to show holds a file's name, a tab, a line end and "\.", which a dump
# writes in its own way and the backup must not take for anything.
row() { # name bytes [what the picture holds [what its small copy holds]]
  local sha=NULL small=NULL
  if [ $# -ge 3 ]; then sha="'$(sum "$3")'"; fi
  if [ $# -ge 4 ]; then small="'$(sum "$4")'"; fi
  sql "INSERT INTO submission_files (submission_id, field_key, kind, bytes, width, height, description, storage_name, sha256, small_sha256)
       SELECT id, 'images', 'png', $2, 3, 2, E'Shows 0000000000000000000000000000dddd.png 9\tand\nmore \\\\.', '$1', $sha, $small FROM submissions" >/dev/null
}
backup_now() { sleep 1 && compose run --rm -T backup now; }
files_tool() { # image, then the arguments of backup-files.sh; the directory is /b
  docker run --rm -i --entrypoint sh -v "$work/portable:/b:ro" -v "$work/backup-files.sh:/backup-files.sh:ro" \
    -v "$work/backup-retention.sh:/backup-retention.sh:ro" -e BACKUP_KEEP_HOURLY=1 -e BACKUP_KEEP_DAILY=0 \
    -e BACKUP_KEEP_WEEKLY=0 -e BACKUP_KEEP_MONTHLY=0 "$1" /backup-files.sh "${@:2}"
}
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
  chmod -R u+w "$work" 2>/dev/null || true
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

step "Which backups are whole, and what may go, is the same under dash and mawk, under busybox, and here"
mkdir -p "$work/portable/files"
p1=00000000000000000000000000000001.png
p2=00000000000000000000000000000002.jpg
p3=00000000000000000000000000000003.webp
p4=00000000000000000000000000000004.png
for name in "$p1" "$(small "$p1")" "$p2" "$p3" "$p4" notes.txt "two words.png"; do printf '%s' "$name" >"$work/portable/files/$name"; done
ln -s "$p1" "$work/portable/files/00000000000000000000000000000009.png"
for hour in 08 09 10 11 12; do : >"$work/portable/elochair-20270310T${hour}0000Z.dump"; done
# Every copy holds its own name. The lists, each a name and a size on a line: one with a
# companion that has the SHA-256 of each of its copies; one whose companion has it for one of
# two, the other copy cut short; and one, set aside, whose copy is the size the list says and
# is not the file its companion names.
sums_line() { printf '%s  files/%s\n' "$(sum "$1")" "$1"; }
printf '%s 36\n%s 43\n' "$p1" "$(small "$p1")" >"$work/portable/elochair-20270310T100000Z.files"
{ sums_line "$p1"; sums_line "$(small "$p1")"; } >"$work/portable/elochair-20270310T100000Z.sha256"
printf '%s 36\n%s 99\n' "$p1" "$p2" >"$work/portable/elochair-20270310T110000Z.files"
sums_line "$p1" >"$work/portable/elochair-20270310T110000Z.sha256"
printf '%s 37\n' "$p3" >"$work/portable/before-the-deadline.files"
other=$(printf '%037d' 0) # thirty-seven bytes, as the list says, and another file
printf '%s  files/%s\n' "$(sum "$other")" "$p3" >"$work/portable/before-the-deadline.sha256"
# Nothing may be written there for now, here or in the images: what `verify` finds is
# written down where it can be, and that is tried below.
chmod a-w "$work/portable"
for arguments in "unused /b" "complete /b" "missing /b /b/elochair-20270310T110000Z.files" "prune /b" "damaged /b" \
  "verify /b" "verify /b /b/elochair-20270310T100000Z.files" "verify /b /b/no-such.files" "sha256 /b/files/$p1" "sha256 /b/files/none"; do
  # What it prints and how it ends: `verify` fails where anything is wrong.
  # shellcheck disable=SC2086 # the arguments are words
  expected=$(
    BACKUP_KEEP_HOURLY=1 BACKUP_KEEP_DAILY=0 BACKUP_KEEP_WEEKLY=0 BACKUP_KEEP_MONTHLY=0 \
      sh "$work/backup-files.sh" ${arguments//\/b/$work/portable} 2>/dev/null
    echo "status $?"
  )
  for image in postgres:16 rclone/rclone; do
    # shellcheck disable=SC2086
    actual=$(
      files_tool "$image" $arguments 2>/dev/null
      echo "status $?"
    )
    [ "$actual" = "$expected" ] || fail "$image disagrees on '$arguments': '$actual', not '$expected'"
  done
  echo "ok   $arguments: $(printf '%s' "$expected" | tr '\n' ' ')"
done
verified=$(sh "$work/backup-files.sh" verify "$work/portable" 2>"$work/unrecorded.log" || true)
for line in \
  "elochair-20270310T100000Z.files: whole: 2 copies, 2 checked by SHA-256, 0 by size only, 0 wrong" \
  "elochair-20270310T110000Z.files: $p2 is 36 bytes, and the list says 99" \
  "elochair-20270310T110000Z.files: NOT WHOLE: 2 copies, 1 checked by SHA-256, 0 by size only, 1 wrong" \
  "before-the-deadline.files: $p3 is not the file the list names: its SHA-256 differs" \
  "before-the-deadline.files: NOT WHOLE: 1 copies, 0 checked by SHA-256, 0 by size only, 1 wrong"; do
  printf '%s\n' "$verified" | grep -qxF "$line" || fail "verify does not say '$line': $verified"
done
[ "$(printf '%s\n' "$verified" | wc -l)" -eq 5 ] || fail "verify says more than those five lines: $verified"
grep -q "was NOT recorded" "$work/unrecorded.log" || fail "verify does not say that it could not write down what it found: $(cat "$work/unrecorded.log")"
if sh "$work/backup-files.sh" verify "$work/portable" >/dev/null 2>&1; then fail "verify passed a directory with a copy that is cut short and one that is not the file its list names"; fi
sh "$work/backup-files.sh" verify "$work/portable" "$work/portable/elochair-20270310T100000Z.files" >/dev/null || fail "verify failed a list whose copies are all as it says"
[ "$(sh "$work/backup-files.sh" sha256 "$work/portable/files/$p1")" = "$(sum "$p1")" ] || fail "the SHA-256 of a copy is not the one sha256sum gives"
[ "$(sh "$work/backup-files.sh" complete "$work/portable" | tr '\n' ' ')" = "before-the-deadline.files by-size sha256:1/1 elochair-20270310T100000Z.files by-size sha256:2/2 " ] ||
  fail "the lists that are whole by names and sizes are not the two expected, each said to be judged by size and to have a SHA-256 on record for every file"
# A companion is what every checksum tool reads: the stock one of each image, and the one
# here, say of each backup what verify says, from inside the directory.
stock() { # image, companion
  docker run --rm --entrypoint sh -v "$work/portable:/b:ro" "$1" -c "cd /b && sha256sum -c $2" >/dev/null 2>&1
}
for image in postgres:16 rclone/rclone; do
  stock "$image" elochair-20270310T100000Z.sha256 || fail "sha256sum -c in $image fails a backup whose copies are the files it names"
  if stock "$image" before-the-deadline.sha256; then fail "sha256sum -c in $image passes a copy that is not the file its backup names"; fi
done
(cd "$work/portable" && sha256sum -c elochair-20270310T100000Z.sha256 >/dev/null) || fail "sha256sum -c here fails a backup whose copies are the files it names"
echo "ok   sha256sum -c reads a companion in both images and here: one backup passes, the one with the wrong copy fails"
[ "$(sh "$work/backup-files.sh" unused "$work/portable")" = "$p4" ] || fail "the copy no list names is not the one printed"
[ "$(sh "$work/backup-files.sh" missing "$work/portable" "$work/portable/elochair-20270310T110000Z.files")" = "$p2" ] || fail "the copy that is cut short is not the one printed"
expected_prune=$(printf 'elochair-20270310T%s0000Z.dump\n' 11 09 08)
[ "$(BACKUP_KEEP_HOURLY=1 BACKUP_KEEP_DAILY=0 BACKUP_KEEP_WEEKLY=0 BACKUP_KEEP_MONTHLY=0 sh "$work/backup-files.sh" prune "$work/portable")" = "$expected_prune" ] ||
  fail "the newest whole backup (10 o'clock) and the newest dump (12) should stay"
# What verify finds wrong with a copy that is there is written down where the directory can
# be written to, and nothing may be pruned while it stands: in both images and here alike.
chmod u+w "$work/portable"
sh "$work/backup-files.sh" verify "$work/portable" >/dev/null 2>&1 || true
record="$p2 size: is 36 bytes, and elochair-20270310T110000Z.files says 99
$p3 sha256: is not the file before-the-deadline.files names"
[ "$(sort "$work/portable/damaged")" = "$record" ] || fail "what verify found wrong is not on record as expected: $(cat "$work/portable/damaged")"
for arguments in "damaged /b" "prune /b" "unused /b"; do
  # shellcheck disable=SC2086
  expected=$(
    BACKUP_KEEP_HOURLY=1 BACKUP_KEEP_DAILY=0 BACKUP_KEEP_WEEKLY=0 BACKUP_KEEP_MONTHLY=0 \
      sh "$work/backup-files.sh" ${arguments//\/b/$work/portable} 2>/dev/null | sort
    echo "status ${PIPESTATUS[0]}"
  )
  for image in postgres:16 rclone/rclone; do
    # shellcheck disable=SC2086
    actual=$(
      files_tool "$image" $arguments 2>/dev/null | sort
      echo "status ${PIPESTATUS[0]}"
    )
    [ "$actual" = "$expected" ] || fail "$image disagrees on '$arguments' with a copy on record: '$actual', not '$expected'"
  done
  echo "ok   with two copies on record, $arguments: $(printf '%s' "$expected" | tr '\n' ' ')"
done
[ "$(BACKUP_KEEP_HOURLY=1 BACKUP_KEEP_DAILY=0 BACKUP_KEEP_WEEKLY=0 BACKUP_KEEP_MONTHLY=0 sh "$work/backup-files.sh" prune "$work/portable" 2>/dev/null || echo "status $?")" = "status 75" ] ||
  fail "prune printed something, or did not fail with status 75, while a copy is on record as wrong"
# The copy that was cut short is taken away, and the other is made the file its backup names:
# a check of every list reads it, and nothing stands on record.
rm "$work/portable/files/$p2"
printf '%s' "$other" >"$work/portable/files/$p3"
sh "$work/backup-files.sh" verify "$work/portable" >/dev/null 2>&1 || true
[ ! -e "$work/portable/damaged" ] || fail "a record stands although one copy was taken away and the other is right: $(cat "$work/portable/damaged")"

step "Starting db and backup: the first dump is taken without being asked for"
compose up -d --wait db backup
[ "$(dumps | wc -l)" -eq 1 ] || fail "expected one dump after start, found: $(dumps)"
first=$(dumps)
[[ ${first##*/} =~ ^elochair-[0-9]{8}T[0-9]{6}Z\.dump$ ]] || fail "unexpected dump name: $first"
[ -n "$(find "$first" -perm 600 -user "$(id -u)")" ] || fail "the dump is not private to the directory's owner: $(ls -ln "$first")"
[ -n "$(find "$work/backups" -maxdepth 0 -perm 700)" ] || fail "the backup directory is not private: $(ls -lnd "$work/backups")"
[ -z "$(find "$work/backups" -name '*.partial')" ] || fail "a .partial file was left behind"
echo "ok   ${first##*/}, mode 600, owned by uid $(id -u)"

step "A database from before files is backed up whole: its list is there, and names nothing"
[ -f "${first%.dump}.files" ] || fail "the first dump has no list of its files"
[ ! -s "${first%.dump}.files" ] || fail "the list of a database with no table of files is not empty"
compose run --rm -T backup healthy | grep -q "with the 0 files it names" || fail "the health check does not say the dump names no files"

step "Loading the real schema, and a proposal for the files to belong to"
for migration in "$root"/apps/server/drizzle/*.sql; do
  compose exec -T db psql -U elochair -d elochair -v ON_ERROR_STOP=1 -q <"$migration"
done
sql "INSERT INTO people (email, display_name) VALUES ('before@example.org', 'Before the dump');
     INSERT INTO audit_log (actor_kind, action) VALUES ('system', 'e2e.before');
     INSERT INTO conferences (slug, config) VALUES ('e2e', '{}');
     INSERT INTO submissions (conference_id, owner_person_id, type_key, language, title, abstract)
       SELECT c.id, p.id, 'exhibit', 'en', 'A made-up work', 'About it' FROM conferences c, people p;" >/dev/null

step "The files a dump names are copied with it, each with its small copy, and only those"
a=00000000000000000000000000000a11.png
b=00000000000000000000000000000b22.jpg
c=00000000000000000000000000000c33.webp
d=0000000000000000000000000000dddd.png
# Two pictures as the app stores them, each with its small copy, belonging to the app's user.
# And what no row names: a picture whose row is gone (c), the name the descriptions mention
# (d), another name, a file still being written, a link and a directory named like files.
in_files "chown 1000:1000 /files && cd /files && printf 'picture a' > $a && printf 'picture b' > $b &&
  printf 'small a' > $(small "$a") && printf 'small b' > $(small "$b") &&
  printf 'no row' > $c && printf 'small c' > $(small "$c") && printf 'mentioned' > $d &&
  printf 'not ours' > notes.txt && printf 'half' > tmp-00000000000000000000000000000c33 &&
  ln -s /etc/passwd 00000000000000000000000000000d44.png && mkdir 00000000000000000000000000000e55.webp &&
  chown -h 1000:1000 ./* && chmod 644 $a $b $c $d *-small.webp"
row "$a" 9 "picture a" "small a"
row "$b" 9 "picture b" "small b"
backup_now >"$work/first-files.log"
grep -q "with its files (2 files, 4 newly copied, 4 read and held to their SHA-256)" "$work/first-files.log" || fail "the backup does not say that it held each new copy to its SHA-256: $(cat "$work/first-files.log")"
newest=$(dumps | tail -n 1)
[ "$(copies)" = "$(small "$a") $a $(small "$b") $b " ] || fail "expected copies of the two pictures and their small copies and nothing else, found: $(copies)"
[ "$(sort "${newest%.dump}.files" | tr '\n' ' ')" = "$(small "$a") 7 $a 9 $(small "$b") 7 $b 9 " ] ||
  fail "the list does not name the two pictures and their small copies, each with its size and nothing else: $(cat "${newest%.dump}.files")"
[ "$(LC_ALL=C sort -k2 "${newest%.dump}.sha256" | tr '\n' ' ')" = "$(sum "small a")  files/$(small "$a") $(sum "picture a")  files/$a $(sum "small b")  files/$(small "$b") $(sum "picture b")  files/$b " ] ||
  fail "the companion does not have, for each of the four, the SHA-256 its row has: $(cat "${newest%.dump}.sha256")"
(cd "$work/backups" && sha256sum -c "$(basename "${newest%.dump}.sha256")" >/dev/null) || fail "a stock sha256sum -c does not pass the new backup from inside the directory"
[ -n "$(find "${newest%.dump}.sha256" -perm 600 -user "$(id -u)")" ] || fail "the companion is not private to the directory's owner"
[ "$(cat "$work/backups/files/$a")" = "picture a" ] || fail "the copy is not the file"
[ -n "$(find "$work/backups/files/$a" -perm 600 -user "$(id -u)")" ] || fail "the copy is not private to the directory's owner"
[ -n "$(find "$work/backups/files" -maxdepth 0 -perm 700)" ] || fail "the directory of copies is not private"
compose run --rm -T backup healthy | grep -q "with the 2 files it names" || fail "the health check does not count the files"
compose run --rm -T backup list | head -n 1 | grep -q "  2 files, each with its SHA-256$" || fail "the list of dumps does not say how many files the newest names, and that it has a SHA-256 for each"
if compose exec -T backup sh -c 'touch /files/written-by-the-backup' 2>/dev/null; then
  fail "the backup service can write to the app's files"
fi
echo "ok   the two pictures the dump names are copied and listed; what no row names is left out"

step "A picture taken off its form the way the app does it is not carried by the next backup"
# The row goes at once; the bytes stay on the app's disk for a day.
sql "DELETE FROM submission_files WHERE storage_name = '$a'" >/dev/null
backup_now >/dev/null
newest=$(dumps | tail -n 1)
[ "$(in_files "cat /files/$a")" = "picture a" ] || fail "the test removed the bytes, which the app keeps for a day"
[ "$(sort "${newest%.dump}.files" | tr '\n' ' ')" = "$(small "$b") 7 $b 9 " ] || fail "the next backup still names the removed picture: $(cat "${newest%.dump}.files")"
[ -e "$work/backups/files/$b" ] || fail "the copy of a picture that is still there was removed"
if listed_somewhere "$a"; then
  # This test ran across the top of an hour: the dump from before the removal is still kept.
  [ -e "$work/backups/files/$a" ] || fail "a copy was removed while a dump still names it"
else
  if [ -e "$work/backups/files/$a" ] || [ -e "$work/backups/files/$(small "$a")" ]; then
    fail "a copy that no dump names any more was kept: $(copies)"
  fi
fi
for list in "$work"/backups/elochair-*.files; do
  [ -e "${list%.files}.dump" ] || fail "a list outlived its dump: $list"
done
compose run --rm -T backup healthy >/dev/null || fail "unhealthy after a picture was removed"
echo "ok   the removed picture is in no new backup, and its copy goes with the last dump that names it"

step "A backup whose files cannot all be copied is no backup: nothing older goes, and the health check says no at once"
before=$(dumps)
# A new picture that the backup cannot read.
in_files "cd /files && printf 'picture e' > 00000000000000000000000000000e77.png && chown 1000:1000 00000000000000000000000000000e77.png && chmod 000 00000000000000000000000000000e77.png"
e=00000000000000000000000000000e77.png
row "$e" 9 "picture e"
if backup_now >"$work/failed.log" 2>&1; then fail "a backup succeeded although a picture could not be read"; fi
grep -q "FAILED: could not copy $e" "$work/failed.log" || fail "the picture that could not be copied was not named: $(cat "$work/failed.log")"
[ "$(dumps)" = "$before" ] || fail "the set of dumps changed although the backup failed"
[ -z "$(find "$work/backups" -name '*.partial')" ] || fail "the failed backup left something half-written"
if compose run --rm -T backup healthy >"$work/health.log" 2>&1; then fail "healthy right after a failed backup"; fi
grep -q "the last backup failed" "$work/health.log" || fail "the health check does not say the last backup failed: $(cat "$work/health.log")"
in_files "chmod 644 /files/$e"
backup_now >/dev/null
compose run --rm -T backup healthy >/dev/null || fail "unhealthy after the picture could be read again"
# And a picture the volume has lost, while its row is there.
before=$(dumps)
in_files "rm /files/$b /files/$(small "$b")"
if backup_now >"$work/failed.log" 2>&1; then fail "a backup succeeded although a picture is missing from the volume"; fi
grep -q "are not in FILES_DIR" "$work/failed.log" || fail "the missing picture was not said: $(cat "$work/failed.log")"
[ "$(dumps)" = "$before" ] || fail "the set of dumps changed although the backup failed"
if compose run --rm -T backup healthy >/dev/null 2>&1; then fail "healthy right after a failed backup"; fi
echo "ok   both failures are logged, leave the last whole backup as it was, and show at once"

step "Putting files back: what the volume lacks, from the copies, and nothing else"
in_files "printf 'added since' > /files/00000000000000000000000000000f66.png"
compose run --rm -T restore-files latest | tee "$work/restore-files.log"
grep -q "put back 2 files" "$work/restore-files.log" || fail "restore-files did not say it put the picture and its small copy back"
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
grep -q "$b is missing" "$work/restore-files.log" || fail "the missing copy was not named: $(cat "$work/restore-files.log")"
grep -q "NOTHING was put back" "$work/restore-files.log" || fail "restore-files does not say that it put nothing back"
if compose run --rm -T backup healthy >/dev/null 2>&1; then fail "healthy although a copy the newest backup names is missing"; fi
mv "$work/backups/files/$b.away" "$work/backups/files/$b"
compose run --rm -T restore-files latest >/dev/null
# With the volume whole again the next backup works, and the failure is no longer the last word.
backup_now >/dev/null
compose run --rm -T backup healthy >/dev/null || fail "unhealthy with every picture and every copy in place"
echo "ok   a picture put back as the app's own; a missing copy is named; backups carry on"

step "Each copy is held to the SHA-256 its row has; one that is there is never replaced; what a check finds wrong is on record until it is settled"
newest_list() { local newest; newest=$(dumps | tail -n 1); printf '%s' "${newest%.dump}.files"; }
newest_sums() { local newest; newest=$(dumps | tail -n 1); printf '%s' "${newest%.dump}.sha256"; }
on_record() { [ -f "$work/backups/damaged" ] && grep -q "^$1 $2: " "$work/backups/damaged"; }
# The service's own rounds are kept out of this step, and it starts afresh after it. Every
# backup here is taken by hand, and what a backup reads is counted: a round of the service's
# in between would take that backup instead. And a round that met one of the failures made
# here (or in the steps above) waits five minutes before its next, which the step after this
# one cannot wait for.
compose stop backup >/dev/null 2>&1
compose run --rm -T backup verify >"$work/verify.log"
cat "$work/verify.log"
grep -q "$(basename "$(newest_list)"): whole: 3 copies, 3 checked by SHA-256, 0 by size only, 0 wrong" "$work/verify.log" || fail "verify does not say that the newest backup's three copies are the files its list names"
grep -q "verified: every copy named above is there" "$work/verify.log" || fail "verify does not end by saying so"
# A picture whose bytes in the volume are not the ones the app recorded, at the same size: it
# was damaged, or another file was put in its place.
g=00000000000000000000000000000a88.png
before=$(dumps)
in_files "printf 'PICTURE g' > /files/$g"
row "$g" 9 "picture g"
if backup_now >"$work/failed.log" 2>&1; then fail "a backup succeeded although a picture is not the file that was stored"; fi
grep -q "FAILED: the copy just made of $g is not the file that was stored" "$work/failed.log" || fail "the picture that is not the one that was stored was not named: $(cat "$work/failed.log")"
[ "$(dumps)" = "$before" ] || fail "the set of dumps changed although the backup failed"
[ ! -e "$work/backups/files/$g" ] || fail "a copy that is not the file that was stored was kept"
[ -z "$(find "$work/backups" -name '*.partial')" ] || fail "the failed backup left something half-written"
if compose run --rm -T backup healthy >"$work/health.log" 2>&1; then fail "healthy right after a backup failed on a SHA-256"; fi
grep -q "the last backup failed.*$g" "$work/health.log" || fail "the health check does not name the picture: $(cat "$work/health.log")"
in_files "printf 'picture g' > /files/$g"
backup_now >/dev/null
[ "$(cat "$work/backups/files/$g")" = "picture g" ] || fail "the picture was not copied once it was the file that was stored"
# A row with no SHA-256, as a version of the app from before writes one: it is on the list
# and not in the companion. When the app has recorded it (at its next start), the copy that
# is there is read, once.
h=00000000000000000000000000000b99.png
in_files "printf 'picture h' > /files/$h"
row "$h" 9
backup_now >/dev/null
grep -qx "$h 9" "$(newest_list)" || fail "a row with no SHA-256 is not on the list: $(cat "$(newest_list)")"
if grep -q "files/$h" "$(newest_sums)"; then fail "the companion names a file whose row has no SHA-256: $(cat "$(newest_sums)")"; fi
compose run --rm -T backup healthy | grep -q "1 of its 5 copies known by size only" || fail "the health check does not say that one copy is known by its size only"
compose run --rm -T backup verify >"$work/verify.log"
grep -q "whole: 5 copies, 4 checked by SHA-256, 1 by size only, 0 wrong" "$work/verify.log" || fail "verify does not say that one copy could be checked by size only: $(cat "$work/verify.log")"
sql "UPDATE submission_files SET sha256 = '$(sum "picture h")' WHERE storage_name = '$h'" >/dev/null
backup_now >"$work/backup.log"
grep -q "0 newly copied, 1 read and held to their SHA-256)" "$work/backup.log" || fail "the copy that was there was not read the first time a dump had its SHA-256: $(cat "$work/backup.log")"
grep -qx "$h 9" "$(newest_list)" || fail "the list's line is no longer a name and a size"
grep -qx "$(sum "picture h")  files/$h" "$(newest_sums)" || fail "the companion does not have the SHA-256 the row now holds"
backup_now >"$work/backup.log"
grep -q "0 newly copied, 0 read and held to their SHA-256)" "$work/backup.log" || fail "a copy that a companion already holds the SHA-256 of was read again by a backup: $(cat "$work/backup.log")"
compose run --rm -T backup healthy | grep -q "each with its SHA-256" || fail "the health check does not say that every file has its SHA-256"
# A copy that is there is never replaced. One made before went bad meanwhile, at its size:
# the first backup that can tell fails, writes it down, and leaves it for a person to judge.
i=00000000000000000000000000000caa.png
in_files "printf 'picture i' > /files/$i"
row "$i" 9
backup_now >/dev/null
printf 'PICTURE i' >"$work/backups/files/$i"
sql "UPDATE submission_files SET sha256 = '$(sum "picture i")' WHERE storage_name = '$i'" >/dev/null
before=$(dumps)
if backup_now >"$work/failed.log" 2>&1; then fail "a backup succeeded although a copy from before is not the file its row names"; fi
grep -q "FAILED: the copy of $i that is in /backups/files already is not the file its row names" "$work/failed.log" || fail "the copy that is not the file its row names was not named: $(cat "$work/failed.log")"
[ "$(cat "$work/backups/files/$i")" = "PICTURE i" ] || fail "the copy was replaced, which is for a person to decide"
[ "$(dumps)" = "$before" ] || fail "the set of dumps changed although the backup failed"
on_record "$i" sha256 || fail "the copy is not on record as wrong: $(cat "$work/backups/damaged" 2>&1)"
if compose run --rm -T backup healthy >/dev/null 2>&1; then fail "healthy right after a backup failed on a copy from before"; fi
# And one that is cut short is not copied over either.
printf 'pic' >"$work/backups/files/$i"
if backup_now >"$work/failed.log" 2>&1; then fail "a backup succeeded although a copy is cut short"; fi
grep -q "the copy of $i that is in /backups/files already is 3 bytes, and its row says 9" "$work/failed.log" || fail "the copy that is cut short was not named: $(cat "$work/failed.log")"
[ "$(cat "$work/backups/files/$i")" = "pic" ] || fail "a copy that is there was replaced"
[ "$(dumps)" = "$before" ] || fail "the set of dumps changed although the backup failed"
# Taken away by the operator, it is made afresh and checked, and nothing stands on record.
rm "$work/backups/files/$i"
backup_now >/dev/null
[ "$(cat "$work/backups/files/$i")" = "picture i" ] || fail "no new copy was made once the damaged one was taken away"
[ ! -e "$work/backups/damaged" ] || fail "the record stands although the copy was made afresh: $(cat "$work/backups/damaged")"
compose run --rm -T backup healthy >/dev/null || fail "unhealthy after the copy was made again"
# A copy that changes where it lies after it was checked, at its size. Going by names and
# sizes nothing sees it: the health check passes, and the hourly backup passes and opens no
# file.
printf 'PICTURE b' >"$work/backups/files/$b"
compose run --rm -T backup healthy >/dev/null || fail "the health check read a file: it goes by names and sizes"
backup_now >"$work/backup.log"
grep -q "0 newly copied, 0 read and held to their SHA-256)" "$work/backup.log" || fail "the hourly backup read a copy it did not make: $(cat "$work/backup.log")"
# The service's round whose day's check is due reads every copy: it names the copy and
# writes it down. (The day is brought on by forgetting when the last check was.)
rm -f "$work/backups/last-verify"
compose run --rm -T backup tick >"$work/tick.log" 2>&1 || fail "the round that makes the day's check failed: $(cat "$work/tick.log")"
grep -q "the day's check" "$work/tick.log" || fail "the round did not make the day's check: $(cat "$work/tick.log")"
grep -q "$(basename "$(newest_list)"): $b is not the file the list names: its SHA-256 differs" "$work/tick.log" || fail "the day's check does not name the copy that was changed: $(cat "$work/tick.log")"
grep -q "NOT VERIFIED" "$work/tick.log" || fail "the day's check does not say that it failed"
on_record "$b" sha256 || fail "the copy the day's check found is not on record"
[ -s "$work/backups/last-verify" ] || fail "the day's check left no word of when it was made"
# From then on the health check fails and names it, a backup whose dump names it reads it
# again and fails, and nothing is pruned.
if compose run --rm -T backup healthy >"$work/health.log" 2>&1; then fail "healthy although a copy is on record as wrong"; fi
grep -q "on record as wrong: $b sha256:" "$work/health.log" || fail "the health check does not name the copy on record: $(cat "$work/health.log")"
before=$(dumps)
if backup_now >"$work/failed.log" 2>&1; then fail "a backup succeeded although a copy it names is on record as wrong"; fi
grep -q "the copy of $b that is in /backups/files already is not the file its row names.*is on record as wrong" "$work/failed.log" || fail "the backup does not say that the copy is on record: $(cat "$work/failed.log")"
[ "$(dumps)" = "$before" ] || fail "the set of dumps changed although the backup failed"
if compose run --rm -T backup prune >"$work/prune.log" 2>&1; then fail "a prune went through although a copy is on record as wrong"; fi
grep -q "nothing was pruned" "$work/prune.log" || fail "the prune does not say why it did nothing: $(cat "$work/prune.log")"
[ "$(dumps)" = "$before" ] || fail "a dump was pruned although a copy is on record as wrong"
# A copy that is gone and one that is cut short are said by verify in their own words (and
# the backup is not put back while they are so: see below).
mv "$work/backups/files/$(small "$b")" "$work/backups/files/$(small "$b").away"
printf 'pic' >"$work/backups/files/$e"
if compose run --rm -T backup verify latest >"$work/verify.log" 2>&1; then fail "verify passed although copies are missing and cut short"; fi
grep -q "$(small "$b") is missing" "$work/verify.log" || fail "verify does not name the copy that is gone: $(cat "$work/verify.log")"
grep -q "$e is 3 bytes, and the list says 9" "$work/verify.log" || fail "verify does not name the copy that is cut short: $(cat "$work/verify.log")"
grep -q "NOT WHOLE: 6 copies, 3 checked by SHA-256, 0 by size only, 3 wrong" "$work/verify.log" || fail "verify does not count what is wrong: $(cat "$work/verify.log")"
# Nothing is put back from a backup that is not right from end to end: not the copy that is
# wrong, and not the one beside it that is right.
in_files "rm /files/$b /files/$g"
if compose run --rm -T restore-files latest >"$work/restore-files.log" 2>&1; then fail "restore-files succeeded although a copy is not the file the backup names"; fi
grep -q "$b is not the file the list names: its SHA-256 differs" "$work/restore-files.log" || fail "the copy that is wrong was not named: $(cat "$work/restore-files.log")"
grep -q "NOTHING was put back" "$work/restore-files.log" || fail "restore-files does not say that it put nothing back: $(cat "$work/restore-files.log")"
[ -z "$(in_files "ls /files | grep -e '^$b\$' -e '^$g\$' -e '^tmp-${b%%.*}' -e '^tmp-${g%%.*}' || true")" ] || fail "something was put back from a backup that is not right: $(in_files "ls /files")"
# The copies are put right where they lie. A check of every copy reads them, and takes them
# off the record; then the backup is put back whole, and backups and pruning go on.
mv "$work/backups/files/$(small "$b").away" "$work/backups/files/$(small "$b")"
printf 'picture e' >"$work/backups/files/$e"
printf 'picture b' >"$work/backups/files/$b"
compose run --rm -T backup verify >/dev/null || fail "verify fails with every copy as its list says"
[ ! -e "$work/backups/damaged" ] || fail "the record stands although every copy was read and is right: $(cat "$work/backups/damaged")"
compose run --rm -T restore-files latest >"$work/restore-files.log" 2>&1 || fail "restore-files failed on a backup that is right: $(cat "$work/restore-files.log")"
grep -q "put back 2 files into /files (2 held to their SHA-256, 0 known by size only)" "$work/restore-files.log" || fail "the two pictures were not put back: $(cat "$work/restore-files.log")"
[ "$(in_files "cat /files/$g")" = "picture g" ] || fail "the picture was not put back"
backup_now >/dev/null
compose run --rm -T backup healthy >/dev/null || fail "unhealthy although nothing stands on record and a backup was taken"
compose run --rm -T backup prune >/dev/null || fail "a prune fails with nothing on record"
# The three pictures of this step go as the app takes one off its form.
sql "DELETE FROM submission_files WHERE storage_name IN ('$g', '$h', '$i')" >/dev/null
backup_now >/dev/null
compose run --rm -T backup healthy >/dev/null || fail "unhealthy at the end of the step"
compose start backup >/dev/null 2>&1
[ "$(docker inspect -f '{{.State.Status}}' "$(compose ps -q backup)")" = running ] || fail "the backup service did not start again"
echo "ok   a copy is checked when it is made, the first time a dump has its SHA-256 and by the day's check; one that is there is never replaced; what is found wrong is on record, fails the health check and stops pruning until a check finds it right; nothing is put back from a backup that is not right"

step "A backup that is cut off is a failed backup, and the service takes a new one by itself"
# A table is held so that the dump has to wait, and the run is killed while it waits: no
# trap can run, as when a container is stopped or the machine goes down.
before=$(dumps)
compose exec -T db psql -U elochair -d elochair -c "BEGIN; LOCK TABLE people IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(25);" >/dev/null 2>&1 &
holder=$!
sleep 2
run=$(compose run -d --rm backup now | tail -n 1)
sleep 4
docker kill "$run" >/dev/null
[ -s "$work/backups/last-failure" ] || fail "a backup that was killed left no word that it had started"
if compose run --rm -T backup healthy >"$work/health.log" 2>&1; then fail "healthy right after a backup was killed"; fi
grep -q "interrupted" "$work/health.log" || fail "the health check does not say the backup was interrupted: $(cat "$work/health.log")"
[ "$(dumps)" = "$before" ] || fail "the set of dumps changed although the backup was killed"
# Nothing is done by hand: the service's own next round takes a new backup and clears up.
for ((i = 0; i < 150; i++)); do
  if [ ! -e "$work/backups/last-failure" ] && [ "$(dumps | tail -n 1)" != "$(printf '%s\n' "$before" | tail -n 1)" ]; then break; fi
  sleep 1
done
wait "$holder" || true
[ ! -e "$work/backups/last-failure" ] || fail "no backup was completed after the one that was killed: $(cat "$work/backups/last-failure")"
[ -z "$(find "$work/backups" -name '*.partial')" ] || fail "half-written files were left: $(find "$work/backups" -name '*.partial')"
compose run --rm -T backup healthy >/dev/null || fail "unhealthy after the service took a new backup"
echo "ok   killed while it waited; unhealthy at once; a new backup $(basename "$(dumps | tail -n 1)") by the next round"

step "Setting a backup aside keeps its files, whatever the scheduled backups do afterwards"
compose run --rm -T backup set-aside before-the-deadline | tee "$work/aside.log"
grep -q "with before-the-deadline.files" "$work/aside.log" || fail "the list was not set aside with the dump"
if [ ! -f "$work/backups/before-the-deadline.dump" ] || [ ! -f "$work/backups/before-the-deadline.files" ]; then
  fail "the dump and its list are not both there"
fi
grep -q "^$e 9$" "$work/backups/before-the-deadline.files" || fail "the list that was set aside does not name the picture"
grep -qx "$(sum "picture e")  files/$e" "$work/backups/before-the-deadline.sha256" || fail "the companion was not set aside with the list"
# The picture is taken off its form, and the scheduled backups move on.
sql "DELETE FROM submission_files WHERE storage_name = '$e'" >/dev/null
backup_now >/dev/null
backup_now >/dev/null
[ -e "$work/backups/files/$e" ] || fail "the copy of a picture that only the backup set aside names was removed"
compose run --rm -T backup list | grep -q "^before-the-deadline.dump  .*  2 files, each with its SHA-256  (set aside)$" || fail "the backup set aside is not listed with its files: $(compose run --rm -T backup list)"
# The app's own sweep takes the bytes a day later; the backup set aside still puts them back.
in_files "rm /files/$e"
compose run --rm -T restore-files before-the-deadline.dump | grep -q "put back 1 files" || fail "the backup set aside did not put its picture back"
[ "$(in_files "cat /files/$e")" = "picture e" ] || fail "the picture was not put back from the backup set aside"
in_files "rm /files/$e"
# A dump copied by hand without its list keeps no file, and is said to be a database-only backup.
cp "$work/backups/before-the-deadline.dump" "$work/backups/by-hand.dump"
compose run --rm -T backup healthy | grep -q "note: by-hand.dump is a database-only backup" || fail "a dump without its list is not said to be database-only"
if compose run --rm -T restore-files by-hand.dump >"$work/restore-files.log" 2>&1; then fail "restore-files worked from a dump with no list"; fi
grep -q "is a database-only backup" "$work/restore-files.log" || fail "restore-files does not say the dump is database-only"
# Deleted together, the pair lets its files go at the next prune.
rm "$work/backups/before-the-deadline.dump" "$work/backups/before-the-deadline.files" "$work/backups/before-the-deadline.sha256" "$work/backups/by-hand.dump"
compose run --rm -T backup prune >/dev/null
if ! listed_somewhere "$e"; then
  [ ! -e "$work/backups/files/$e" ] || fail "a copy that no list names any more was kept"
fi
echo "ok   set aside with its list, kept through later backups, restored from, and let go when deleted"

step "A picture of a conference's own page is carried, listed and put back exactly as a proposal's is"
# The pictures of the conferences' own pages are rows of another table (page_images), kept in
# the same directory under names of the same form: a dump names them with the proposals'.
p=0000000000000000000000000000f0f0.png
in_files "cd /files && printf 'page picture' > $p && printf 'small page' > $(small "$p") &&
  chown 1000:1000 $p $(small "$p") && chmod 644 $p $(small "$p")"
sql "INSERT INTO page_images (conference_id, kind, bytes, width, height, description, storage_name, sha256, small_sha256)
     SELECT id, 'png', 12, 3, 2, E'Shows $d 9\tand\nmore \\\\.', '$p', '$(sum "page picture")', '$(sum "small page")' FROM conferences" >/dev/null
backup_now >/dev/null
newest=$(dumps | tail -n 1)
grep -qx "$p 12" "${newest%.dump}.files" || fail "the list does not name the page's picture with its size: $(cat "${newest%.dump}.files")"
grep -qx "$(small "$p") 10" "${newest%.dump}.files" || fail "the list does not name the small copy of the page's picture: $(cat "${newest%.dump}.files")"
grep -q "^$b 9$" "${newest%.dump}.files" || fail "the list no longer names the proposal's picture beside the page's: $(cat "${newest%.dump}.files")"
if grep -q "^$d " "${newest%.dump}.files"; then fail "a name that a description only mentions was taken for a file"; fi
grep -qx "$(sum "page picture")  files/$p" "${newest%.dump}.sha256" || fail "the companion does not have the SHA-256 the page's picture has in its row"
[ "$(cat "$work/backups/files/$p")" = "page picture" ] || fail "the copy of the page's picture is not the file"
compose run --rm -T backup verify "${newest##*/}" >/dev/null || fail "the backup with a page's picture does not verify"
in_files "rm /files/$p"
compose run --rm -T restore-files "${newest##*/}" | grep -q "put back 1 files" || fail "the page's picture was not put back"
[ "$(in_files "cat /files/$p")" = "page picture" ] || fail "the page's picture that was put back is not the picture"
# The page lets the picture go: its row goes, and the next backup no longer names it.
sql "DELETE FROM page_images WHERE storage_name = '$p'" >/dev/null
in_files "rm /files/$p /files/$(small "$p")"
backup_now >/dev/null
newest=$(dumps | tail -n 1)
if grep -q "^$p " "${newest%.dump}.files"; then fail "the next backup still names the page's picture: $(cat "${newest%.dump}.files")"; fi
echo "ok   a page's picture is in the dump's list and its companion, verified, and put back"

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
# From a backup set aside under a name of its own: the way to keep one for good.
compose run --rm -T backup set-aside before-upgrade "${good##*/}" >/dev/null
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
# And its files, from the same dump: the database and the files are restored together.
[ "$(sql "SELECT string_agg(storage_name, ',') FROM submission_files")" = "$b" ] || fail "the rows of the files were not restored"
in_files "rm /files/$b"
compose run --rm -T restore-files "${good##*/}" | grep -q "put back 1 files" || fail "the dump's picture was not put back"
[ "$(in_files "cat /files/$b")" = "picture b" ] || fail "the picture of the restored row is not there"
echo "ok   restored, files and all; the database as it was is kept as $previous"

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
