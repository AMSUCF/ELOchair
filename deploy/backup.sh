#!/usr/bin/env bash
# Backups for ELOchair: scheduled dumps of the database with rolling retention, each together
# with the files its rows name (the pictures people added to proposals).
#
# This is the `backup` service of deploy/docker-compose.yml; "Backups" in deploy/README.md is the
# operator's guide. The database connection comes from the usual PG* variables.
#
#   backup.sh loop                       run forever: a backup whenever the newest whole one is
#                                        older than BACKUP_INTERVAL_MINUTES
#   backup.sh now                        one backup now, then apply the retention policy
#   backup.sh list                       the backups, newest first, and those set aside
#   backup.sh prune [--dry-run]          apply the retention policy, or only print what it deletes
#   backup.sh healthy                    exit 0 if the last backup worked and the newest one is
#                                        recent enough and whole (healthcheck)
#   backup.sh verify [FILE]              READ every file the backups name (or the one backup
#                                        FILE, which may be "latest") and hold it to its size
#                                        and its SHA-256; says what is wrong, and fails
#   backup.sh set-aside NAME [FILE]      keep a backup (FILE, or the latest) under a name of your
#                                        own, where retention never reaches it: the dump and the
#                                        list of its files together
#   backup.sh restore [--into DB] FILE   replace the database with a dump (FILE may be "latest"),
#                                        keeping the previous database under another name;
#                                        with --into, restore into a new database instead
#   backup.sh restore-files FILE         put back, into FILES_DIR, the files that dump names and
#                                        the directory lacks (FILE may be "latest"), each held
#                                        to its SHA-256 before it gets its name. It needs
#                                        FILES_DIR writable: the `restore-files` service has it so
#
# A backup is a dump TOGETHER with its files (spec 05, section 1.5). FILES_DIR is the directory
# the app keeps the files in, mounted read-only. A new backup is made in this order:
#   - the dump is written as elochair-<stamp>.dump.partial and read back;
#   - the files it names are read OUT OF THE DUMP ITSELF (the rows of submission_files, as
#     pg_restore prints them): the list of a dump's files is what that very dump holds, so it
#     cannot disagree with it, whatever the database or the directory have become since;
#   - each of those files that the copies in $BACKUP_DIR/files/ lack is copied there, with its
#     small copy (the app gives each file a name once, and never writes a file again), and the
#     copy is held to the SHA-256 in the file's row before it is given its name;
#   - the list is written as elochair-<stamp>.files (a name, a size and that SHA-256 on each
#     line), and every file on it is checked to be among the copies at that size;
#   - only then do the list and the dump get their names, and only then is anything older pruned.
# So a dump with the final name always has its list and its files, and a backup that could not
# be completed leaves nothing behind and takes nothing away: `healthy` says no at once.
#
# ONE copy of each file is kept, and it is read to be hashed when that proves something new,
# not every hour (deploy/README.md, "Each file once, and held to its SHA-256"):
#   - when it is copied: the new copy is hashed before it gets its name;
#   - when a list names, with a SHA-256, a copy that is there already and that no list in the
#     directory names with that SHA-256 yet (the first backup after the app recorded the hashes
#     of files from before; a copy that came here another way): it is read once, and the list
#     that then gets its name is what says so from then on;
#   - by `verify`, which reads every copy, and by `restore-files`, which reads what it puts back.
# A copy that is not the file its row names fails the backup as a missing file does. It is
# never replaced by this script: which of the two is damaged is for a person to say.
# A row with no SHA-256 (the app has not recorded one yet) gives a line with a name and a
# size, and that file is known by its size, as every file was before.
#
# A backup that is INTERRUPTED (the process is killed, the container stops or restarts, the
# machine goes down) is a failed backup too, and no trap is relied on to say so: before any
# work, a run writes "started <time>" into last-failure, and that file goes only when the pair
# is complete and checked. A run that is cut off leaves it, and perhaps half-written files
# (.partial). Whether a run is still at work is told by the lock it holds on the directory,
# which the kernel lets go of however the process ends. So where last-failure says "started"
# or a .partial is there, and nobody holds the lock, the last run did not finish: `healthy`
# says no, and the next round takes a new backup at once. That run clears the half-written
# files away first, under the lock, so never while another run could still be writing them.
# A .partial is never counted, listed, restored from or set aside.
# The app takes a file off its disk a day after the row that named it went, so every file a
# dump names is still there to be copied. A list goes when its dump goes, and a copy goes when
# no list in the directory names it (backup-files.sh). A dump with no list beside it is a
# database-only backup: it was taken before files were backed up, or was put here without its
# list.
#
# The contract that anything copying the backups elsewhere relies on ("Off the server" in
# deploy/README.md): a file with the name elochair-<UTC yyyymmddThhmmssZ>.dump is always
# complete, and so is the list beside it; the files that list names are in files/.
#
# Which dumps stay is decided by backup-retention.sh and backup-files.sh, next to this file,
# and nowhere else.
set -euo pipefail
export LC_ALL=C
umask 077 # dumps contain personal data and confidential reviews: owner-only

DIR="${BACKUP_DIR:-/backups}"
RETENTION="${BACKUP_RETENTION_SCRIPT:-$(dirname "$0")/backup-retention.sh}"
PAIRS="${BACKUP_FILES_SCRIPT:-$(dirname "$0")/backup-files.sh}"
FILES="${FILES_DIR:-}"      # where the app keeps proposals' files
STORE="$DIR/files"          # the copies
# "started <time>" while a backup is at work or after one was cut off, or the time and the
# reason of one that failed; gone once a backup is complete.
FAILURE="$DIR/last-failure"
LOCKED="" # set once this process holds the directory's lock
INTERVAL_MIN="${BACKUP_INTERVAL_MINUTES:-60}"
MAX_AGE_MIN="${BACKUP_MAX_AGE_MINUTES:-}"
RETRY_MIN=5         # after a failed dump, wait this long before the next attempt
POLL_SECONDS=30     # how often the loop looks at the clock
CLOCK_SLACK=300     # a dump stamped further ahead than this is from a wrong clock: not "recent"
STALE_PARTIAL=86400 # a .partial older than this was left by a dump that was killed part-way

NAME_RE='^elochair-([0-9]{8}T[0-9]{6}Z)\.dump$'
PARTIAL_RE='^elochair-([0-9]{8}T[0-9]{6}Z)\.dump\.partial$'
LIST_PARTIAL_RE='^elochair-([0-9]{8}T[0-9]{6}Z)\.files\.partial$'
LIST_RE='^elochair-([0-9]{8}T[0-9]{6}Z)\.files$'
# A file as the app names one, a picture or its small copy: nothing else is ever copied,
# listed, restored or deleted.
FILE_RE='^[0-9a-f]{32}(\.(jpg|png|webp)|-small\.webp)$'
# What may be set aside is named by the operator, and never as a scheduled backup is.
ASIDE_RE='^[A-Za-z0-9][A-Za-z0-9._-]*$'

log() { printf '%s backup: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

usage() {
  echo "usage: backup.sh loop | now | list | prune [--dry-run] | healthy | verify [FILE|latest] | set-aside NAME [FILE|latest] | restore [--into DB] FILE|latest | restore-files FILE|latest" >&2
  exit 64
}

for setting in INTERVAL_MIN ${MAX_AGE_MIN:+MAX_AGE_MIN}; do
  if ! [[ ${!setting} =~ ^[0-9]{1,6}$ ]] || [ "$((10#${!setting}))" -lt 1 ]; then
    echo "backup: BACKUP_${setting/_MIN/_MINUTES} must be a whole number of minutes, at least 1, not '${!setting}'" >&2
    exit 2
  fi
  printf -v "$setting" '%d' "$((10#${!setting}))"
done
[ -n "$MAX_AGE_MIN" ] || MAX_AGE_MIN=$((2 * INTERVAL_MIN + 5))

# In the container this starts as root. Carry on as the owner of the backup directory, so the
# dumps belong to whoever owns deploy/backups on the host and can be read there without root.
# Putting files back is the one thing done as root: they are written into the app's directory,
# which belongs to the user the app runs as, and are given to that user.
if [ "${1:-}" != restore-files ] && [ "$(id -u)" = 0 ] && [ -d "$DIR" ] && command -v gosu >/dev/null 2>&1; then
  owner=$(stat -c '%u:%g' "$DIR")
  if [ "${owner%%:*}" != 0 ]; then exec gosu "$owner" bash "$0" "$@"; fi
fi

# A backup that was not made: said in the log, and left where `healthy` reads it, so that the
# health check says no at once and not only when the newest backup has grown old.
failed() {
  log "FAILED: $*"
  if [ -d "$DIR" ]; then
    printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >"$FAILURE" 2>/dev/null || true
  fi
}

# Whether a backup, a restore or a prune is at work in the directory right now: it holds the
# lock, which the kernel releases however that process ends. Where flock is not installed
# nobody can tell, and the answer is no.
running_now() {
  command -v flock >/dev/null 2>&1 || return 1
  [ -d "$DIR" ] || return 1
  ! (exec 8<"$DIR" && flock -n 8) 2>/dev/null
}

# The half-written files of a backup that did not finish, one on a line: a dump, a list, a
# copy of a file. Only names this script gives such files.
leftovers() {
  local f name
  for f in "$DIR"/elochair-*.partial "$STORE"/*.partial; do
    [ -f "$f" ] || continue
    name=${f##*/}
    if [[ $name =~ $PARTIAL_RE || $name =~ $LIST_PARTIAL_RE ]]; then
      real_stamp "${BASH_REMATCH[1]}" || continue
    elif [ "${f%/*}" != "$STORE" ] || ! [[ ${name%.partial} =~ $FILE_RE ]]; then
      continue
    fi
    printf '%s\n' "$f"
  done
}

# Before a backup starts: what the run before it left behind, and the word that this one has
# started. Called under the lock, so nothing else is writing a .partial now: whatever is
# half-written is from a run that did not finish, and goes. (Where flock is not installed
# there is no lock to be sure by, and a .partial goes only once it is a day old, in prune.)
begin_run() {
  local f said=""
  if [ -n "$LOCKED" ]; then
    while IFS= read -r f; do
      [ -n "$f" ] || continue
      if rm -f -- "$f"; then log "removed $f, left half-written by a backup that did not finish"; fi
    done <<<"$(leftovers)"
  fi
  if [ -s "$FAILURE" ]; then IFS= read -r said <"$FAILURE" || true; fi
  case "$said" in
    "started "*)
      # The run before this one was cut off. That stands until a backup is complete.
      log "the backup that started at ${said#started } did not finish: it was interrupted. Taking a new one"
      printf '%s the backup that started at %s did not finish: it was interrupted (the process was stopped, the container restarted or the machine went down part-way)\n' \
        "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${said#started }" >"$FAILURE" 2>/dev/null || true
      ;;
    "") printf 'started %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$FAILURE" 2>/dev/null || true ;;
    *) ;; # the reason the last one failed stands until a backup is complete
  esac
}

# BACKUP_TEST_NOW (seconds since the epoch) stands in for the clock in the tests.
now() { printf '%s\n' "${BACKUP_TEST_NOW:-$(date -u +%s)}"; }

# Calendar arithmetic by hand, so nothing depends on which date(1) is installed.
# Sets EPOCH to the seconds since the epoch of a yyyymmddThhmmssZ stamp.
epoch_of() {
  local y=$((10#${1:0:4})) m=$((10#${1:4:2})) d=$((10#${1:6:2}))
  if [ "$m" -le 2 ]; then y=$((y - 1)); fi
  local era=$(((y >= 0 ? y : y - 399) / 400))
  local yoe=$((y - era * 400))
  local doy=$(((153 * ((m + 9) % 12) + 2) / 5 + d - 1))
  local days=$((era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468))
  EPOCH=$((days * 86400 + 10#${1:9:2} * 3600 + 10#${1:11:2} * 60 + 10#${1:13:2}))
}

# Sets STAMP to the yyyymmddThhmmssZ form of seconds since the epoch.
stamp_of() {
  local z=$(($1 / 86400 + 719468)) rest=$(($1 % 86400))
  local era=$((z / 146097))
  local doe=$((z - era * 146097))
  local yoe=$(((doe - doe / 1460 + doe / 36524 - doe / 146096) / 365))
  local doy=$((doe - (365 * yoe + yoe / 4 - yoe / 100)))
  local mp=$(((5 * doy + 2) / 153))
  local d=$((doy - (153 * mp + 2) / 5 + 1)) m=$((mp < 10 ? mp + 3 : mp - 9))
  local y=$((yoe + era * 400 + (m <= 2 ? 1 : 0)))
  printf -v STAMP '%04d%02d%02dT%02d%02d%02dZ' \
    "$y" "$m" "$d" $((rest / 3600)) $((rest % 3600 / 60)) $((rest % 60))
}

# Whether a yyyymmddThhmmssZ stamp names a date and time that can exist. This is the rule of
# backup-retention.sh, which passes over any other name: a file named like a dump for 31 February
# or for 25 o'clock is not one of ours either, so it is never counted, listed, restored from as
# "latest", or deleted.
real_stamp() {
  local y=$((10#${1:0:4})) m=$((10#${1:4:2})) d=$((10#${1:6:2}))
  local days=31
  case "$m" in
    4 | 6 | 9 | 11) days=30 ;;
    2) days=$(((y % 4 == 0 && y % 100 != 0) || y % 400 == 0 ? 29 : 28)) ;;
  esac
  [ "$m" -ge 1 ] && [ "$m" -le 12 ] && [ "$d" -ge 1 ] && [ "$d" -le "$days" ] &&
    [ "$((10#${1:9:2}))" -le 23 ] && [ "$((10#${1:11:2}))" -le 59 ] && [ "$((10#${1:13:2}))" -le 60 ]
}

# Sets STAMPS to the stamps of the dumps in $DIR, newest first. Only files with exactly our name
# pattern and a date that can exist count: anything else in the directory is somebody else's and
# is never touched.
read_stamps() {
  STAMPS=()
  local f s all=()
  for f in "$DIR"/elochair-*.dump; do
    [[ ${f##*/} =~ $NAME_RE ]] || continue
    s=${BASH_REMATCH[1]}
    if [ -f "$f" ] && real_stamp "$s"; then all+=("$s"); fi
  done
  local i
  for ((i = ${#all[@]} - 1; i >= 0; i--)); do STAMPS+=("${all[i]}"); done
}

prune() {
  local dry=""
  case "${1:-}" in
    --dry-run) dry=1 ;;
    "") ;;
    *) usage ;;
  esac
  local name doomed f rc=0 t
  [ -d "$DIR" ] || return 0
  # Which dumps the policy lets go: a whole backup only for a newer whole one, the others as
  # they age (backup-files.sh). It fails, and prints nothing, on a setting it cannot read:
  # nothing is deleted.
  if ! doomed=$(BACKUP_RETENTION_SCRIPT="$RETENTION" sh "$PAIRS" prune "$DIR"); then
    log "ERROR: the retention policy could not be worked out; nothing was deleted"
    return 1
  fi
  for name in $doomed; do
    [[ $name =~ $NAME_RE ]] || continue
    f="$DIR/$name"
    if [ -n "$dry" ]; then
      echo "would delete $f"
    # The list of a dump's files goes with the dump: first, so that no list outlives its dump.
    elif rm -f -- "${f%.dump}.files" && rm -f -- "$f"; then
      log "pruned $f"
    else
      log "ERROR: could not delete $f"
      rc=1
    fi
  done
  t=$(now)
  for f in "$DIR"/elochair-*.dump.partial; do
    [[ ${f##*/} =~ $PARTIAL_RE ]] || continue
    real_stamp "${BASH_REMATCH[1]}" || continue
    epoch_of "${BASH_REMATCH[1]}"
    if [ $((t - EPOCH)) -le "$STALE_PARTIAL" ]; then continue; fi
    if [ -n "$dry" ]; then
      echo "would delete $f"
    elif rm -f -- "$f"; then
      log "removed unfinished $f"
    else
      rc=1
    fi
  done
  # A list whose dump is gone (deleted by hand, say) keeps copies for nothing: it goes too.
  for f in "$DIR"/elochair-*.files; do
    [[ ${f##*/} =~ $LIST_RE ]] || continue
    if [ ! -f "$f" ] || [ -e "${f%.files}.dump" ]; then continue; fi
    if [ -n "$dry" ]; then
      echo "would delete $f"
    else
      rm -f -- "$f" || rc=1
    fi
  done
  # And the copies of files that no list names any more.
  if [ -n "$dry" ]; then
    for name in $(sh "$PAIRS" unused "$DIR" || true); do echo "would delete $STORE/$name"; done
  else
    prune_files || rc=1
  fi
  return "$rc"
}

# Prints "name bytes sha256 small-sha256" for every file the dump at $1 names: read out of the
# dump itself, from the rows of submission_files as pg_restore writes them (the column that
# holds a file's name on the disk, the one that holds its size, and the two that hold the
# SHA-256 of the picture and of its small copy as the app recorded them when it stored them).
# So the list of a dump's files is what that dump holds, whatever has happened in the database
# or in FILES_DIR since. A "-" stands where the row holds no SHA-256, or the table has no such
# column (a dump from before them). A dump with no such table (from before files) names none.
# Fails on a row it cannot read: a backup whose files are not known is not a backup.
dump_names() {
  pg_restore --data-only --table=submission_files --file=- "$1" | awk -F '\t' '
    # The SHA-256 in column i of this row; "-" where there is none; nothing where what is
    # there is not one.
    function sum(i) {
      if (!i || $i == "\\N") return "-"
      return ($i ~ /^[0-9a-f]+$/ && length($i) == 64) ? $i : ""
    }
    /^COPY public[.]submission_files \(/ {
      columns = $0
      sub(/^[^(]*\(/, "", columns)
      sub(/\).*$/, "", columns)
      n = split(columns, column, /, /)
      name = 0
      bytes = 0
      sha = 0
      small = 0
      for (i = 1; i <= n; i++) {
        gsub(/"/, "", column[i])
        if (column[i] == "storage_name") name = i
        if (column[i] == "bytes") bytes = i
        if (column[i] == "sha256") sha = i
        if (column[i] == "small_sha256") small = i
      }
      if (!name || !bytes) { bad = 1; exit }
      rows = 1
      next
    }
    rows && /^\\[.]$/ { rows = 0; next }
    rows {
      if ($name !~ /^[0-9a-f]+[.](jpg|png|webp)$/ || index($name, ".") != 33 || $bytes !~ /^[0-9]+$/) {
        bad = 1
        exit
      }
      if (sum(sha) == "" || sum(small) == "") { bad = 1; exit }
      print $name, $bytes, sum(sha), sum(small)
    }
    END { exit bad }
  '
}

# Whether the file at $1 has the SHA-256 $2: the file is read. Sets WHY where it has not. The
# one way a SHA-256 is computed is backup-files.sh, which fails where it cannot compute one
# (the file cannot be read; no tool for it is installed): that is never taken for a match.
same_file() {
  local got
  WHY=""
  if ! got=$(sh "$PAIRS" sha256 "$1" 2>&1); then
    WHY="its SHA-256 could not be computed: ${got:-no reason was given}"
    return 1
  fi
  if [ "$got" != "$2" ]; then
    WHY="its SHA-256 is not the one recorded for it"
    return 1
  fi
}

# The files of the dump at $2, which will be stamped $1: every picture its rows name, and the
# small copy of each where there is one, copied into $STORE unless a whole copy is there
# already; then the list of them, written as elochair-<stamp>.files.partial and checked. The
# caller gives the list its name together with the dump's. Only files named as the app names
# them, and never through a link. A copy is written under another name first, and held there
# to the SHA-256 its row has, so that a file with its own name in $STORE is always whole, and
# is the file that was stored wherever a SHA-256 says which that is. Anything that goes wrong
# is a failed backup.
copy_files() {
  local dump=$2 list="$DIR/elochair-$1.files" names plan kind name size sum f said=""
  local wanted=0 lacking=0 first="" copied=0 hashed=0 sized=0
  if ! names=$(dump_names "$dump"); then
    failed "the files that the new dump names could not be read out of it; it was discarded and no older backup was touched"
    return 1
  fi
  if [ -n "$names" ]; then
    wanted=$(($(printf '%s\n' "$names" | wc -l)))
    if [ -z "$FILES" ]; then
      failed "the new dump names $wanted files, and FILES_DIR is not set, so they cannot be copied; it was discarded and no older backup was touched"
      return 1
    fi
    if [ ! -d "$FILES" ] || [ ! -r "$FILES" ]; then
      failed "the new dump names $wanted files, and FILES_DIR ($FILES) is not a directory this can read (is its volume mounted?); it was discarded and no older backup was touched"
      return 1
    fi
    if ! mkdir -p "$STORE"; then
      failed "cannot make $STORE for the copies of the files; the new dump was discarded and no older backup was touched"
      return 1
    fi
    chmod 700 "$STORE" 2>/dev/null || true
  fi
  # What to list, what to copy and what to read: "L name size sha256" for every file of the
  # backup ("-" where its row has no SHA-256); "C name size sha256" for those the copies lack
  # or hold at another size; "V name size sha256" for a copy that is there at its size and
  # that no list in the directory names with that SHA-256 yet, so that nothing has held it to
  # it; "M name" for a picture that is not in FILES_DIR at the size its row says. A copy that
  # a list there already names with the same SHA-256 is neither copied nor read again: that
  # list got its name only once its files were checked.
  plan=$(
    (
      rc=0
      if [ -n "$names" ]; then
        find "$FILES" -maxdepth 1 -type f -printf 'F %f %s\n' || rc=1
        printf '%s\n' "$names" | sed 's/^/W /'
      fi
      if [ -d "$STORE" ]; then find "$STORE" -maxdepth 1 -type f -printf 'S %f %s\n' || rc=1; fi
      for f in "$DIR"/*.files; do
        [ -f "$f" ] || continue
        awk 'NF == 3 { print "P", $1, $3 }' "$f" || rc=1
      done
      exit "$rc"
    ) | awk '
      function take(name, size, sum) {
        print "L", name, size, sum
        if (!(name in have) || have[name] "" != size "") print "C", name, size, sum
        else if (sum != "-" && !((name, sum) in proven)) print "V", name, size, sum
      }
      $1 == "F" { if (NF == 3) there[$2] = $3; next }
      $1 == "S" { if (NF == 3) have[$2] = $3; next }
      $1 == "P" { if (NF == 3) proven[$2, $3] = 1; next }
      $1 == "W" && NF == 5 { want[++n] = $2; bytes[$2] = $3; sha[$2] = $4; smallsha[$2] = $5 }
      END {
        for (i = 1; i <= n; i++) {
          name = want[i]
          if (!(name in there) || there[name] "" != bytes[name] "") { print "M", name; continue }
          take(name, bytes[name], sha[name])
          small = substr(name, 1, 32) "-small.webp"
          if (small in there) take(small, there[small], smallsha[name])
        }
      }
    '
  ) || {
    failed "could not read FILES_DIR ($FILES) or $STORE; the new dump was discarded and no older backup was touched"
    return 1
  }
  : >"$list.partial" || {
    failed "cannot write the list of the new dump's files in $DIR; the new dump was discarded and no older backup was touched"
    return 1
  }
  while read -r kind name size sum; do
    case "$kind" in
      M)
        lacking=$((lacking + 1))
        [ -n "$first" ] || first=$name
        ;;
      C)
        [[ $name =~ $FILE_RE ]] || continue
        said=""
        if [ -L "$FILES/$name" ] || ! said=$(cp -- "$FILES/$name" "$STORE/$name.partial" 2>&1); then
          rm -f -- "$STORE/$name.partial"
          failed "could not copy $name into $STORE (${said:-it is not a file}); the new dump was discarded and no older backup was touched"
          return 1
        fi
        # Held to the SHA-256 in its row before it is given its name: what is not the file
        # that was stored never stands among the copies, and never takes a copy's place.
        if [ "$sum" != - ] && ! same_file "$STORE/$name.partial" "$sum"; then
          rm -f -- "$STORE/$name.partial"
          failed "the copy just made of $name is not the file that was stored ($WHY): the file in FILES_DIR ($FILES) is damaged or was changed under its name, or the copy went wrong. No copy of it was kept or replaced; the new dump was discarded and no older backup was touched"
          return 1
        fi
        if ! said=$(mv -f -- "$STORE/$name.partial" "$STORE/$name" 2>&1); then
          rm -f -- "$STORE/$name.partial"
          failed "could not copy $name into $STORE (${said:-it is not a file}); the new dump was discarded and no older backup was touched"
          return 1
        fi
        copied=$((copied + 1))
        if [ "$sum" != - ]; then hashed=$((hashed + 1)); fi
        ;;
      V)
        # A copy an earlier backup made, named with a SHA-256 for the first time: read once.
        [[ $name =~ $FILE_RE ]] || continue
        if ! same_file "$STORE/$name" "$sum"; then
          failed "the copy of $name that is in $STORE already is not the file its row names ($WHY). It was left as it is, and so was the file in FILES_DIR: one of the two is damaged (deploy/README.md, \"A copy that is not the file its list names\"); the new dump was discarded and no older backup was touched"
          return 1
        fi
        hashed=$((hashed + 1))
        ;;
      L)
        [[ $name =~ $FILE_RE ]] || continue
        if [ "$sum" = - ]; then
          sum=""
          sized=$((sized + 1))
        fi
        if ! printf '%s\n' "$name $size${sum:+ $sum}" >>"$list.partial"; then
          failed "could not write the list of the new dump's files in $DIR (is the backup disk full?); the new dump was discarded and no older backup was touched"
          return 1
        fi
        ;;
    esac
  done <<<"$plan"
  if [ "$lacking" -gt 0 ]; then
    failed "$lacking of the $wanted files the new dump names are not in FILES_DIR ($FILES) at the size their rows say, $first for one (is the right volume mounted there?); the new dump was discarded and no older backup was touched"
    return 1
  fi
  # Complete and checked: every file the list names is among the copies, at its size. Then
  # the copies on the disk, and the list that says they are there.
  if ! said=$(sh "$PAIRS" missing "$DIR" "$list.partial") || [ -n "$said" ]; then
    failed "the copy of ${said%%$'\n'*} in $STORE is missing or is not whole after copying; the new dump was discarded and no older backup was touched"
    return 1
  fi
  if { [ "$copied" -gt 0 ] && ! sync "$STORE"; } || ! sync "$list.partial"; then
    failed "the copies of the files could not be written through to the disk; the new dump was discarded and no older backup was touched"
    return 1
  fi
  # What the log says of this backup's files: how many copies were read and held to their
  # SHA-256 in this run (the rest were held to it by an earlier one), and how many its list
  # knows by their size only.
  FILES_SAID="$wanted files, $copied newly copied, $hashed read and held to their SHA-256"
  if [ "$sized" -gt 0 ]; then FILES_SAID="$FILES_SAID, $sized known by size only"; fi
}

# Remove the copies no list names any more. Which those are is decided by backup-files.sh,
# next to this file, and nowhere else: every list in the directory counts, whatever it is
# called, and it names none while there is no list at all.
prune_files() {
  [ -d "$STORE" ] || return 0
  local doomed name f rc=0 t
  if ! doomed=$(sh "$PAIRS" unused "$DIR"); then
    log "ERROR: could not work out which copies of files are still needed; none was deleted"
    return 1
  fi
  for name in $doomed; do
    [[ $name =~ $FILE_RE ]] || continue
    if rm -f -- "$STORE/$name"; then log "pruned files/$name"; else rc=1; fi
  done
  t=$(now)
  for f in "$STORE"/*.partial; do
    [ -f "$f" ] || continue
    if [ $((t - $(stat -c %Y "$f"))) -gt "$STALE_PARTIAL" ]; then rm -f -- "$f" || rc=1; fi
  done
  return "$rc"
}

# Whether the backup stamped $1 is whole: its list is there, and every file it names is among
# the copies at its size. Sets LACKING to the first file that is not, where one is not.
whole() {
  local list="$DIR/elochair-$1.files" said
  LACKING=""
  [ -f "$list" ] || return 1
  if ! said=$(sh "$PAIRS" missing "$DIR" "$list"); then
    LACKING="a file"
    return 1
  fi
  LACKING=${said%%$'\n'*}
  [ -z "$said" ]
}

# How many pictures a list names (their small copies are not counted apart).
pictures_in() {
  printf '%d' "$(($(grep -cE '^[0-9a-f]{32}\.(jpg|png|webp) ' "$1" || true)))"
}

# What a list says of the SHA-256 of the copies it names, in a few words: nothing for a list
# that names no file. A copy is a line of the list: a picture, or a small copy.
hashes_in() {
  awk 'NF >= 2 { named++ } NF == 2 { sized++ } END {
    if (!named) exit
    if (!sized) print ", each with its SHA-256"
    else print ", " sized " of its " named " copies known by size only"
  }' "$1"
}

# One dump, restore or prune at a time, across containers too: the lock is on the directory itself.
# Where flock is installed this never succeeds without holding the lock: a directory that is not
# there cannot be locked, and saying yes would let the caller run beside a dump that creates it.
lock_dir() {
  command -v flock >/dev/null 2>&1 || return 0
  if [ ! -d "$DIR" ]; then
    log "ERROR: $DIR does not exist, so it cannot be locked"
    return 1
  fi
  exec 9<"$DIR"
  local waited=0
  until flock -n 9; do
    waited=$((waited + 1))
    if [ "$waited" -ge 600 ]; then
      log "ERROR: another backup or restore has held $DIR for ten minutes"
      return 1
    fi
    sleep 1
  done
  LOCKED=1
}

take_dump() {
  if ! mkdir -p "$DIR"; then
    log "FAILED: cannot create $DIR"
    return 1
  fi
  chmod 700 "$DIR" 2>/dev/null || true
  lock_dir || return 1
  stamp_of "$(now)"
  local final="$DIR/elochair-$STAMP.dump"
  local partial="$final.partial" list="$DIR/elochair-$STAMP.files"
  if [ -e "$final" ]; then
    log "$final was written this very second; nothing to do"
    return 0
  fi
  # From here until the pair is complete, last-failure says that a backup is not finished.
  begin_run
  if ! pg_dump --format=custom --no-password --lock-wait-timeout=120000 --file="$partial"; then
    rm -f -- "$partial"
    failed "pg_dump did not finish; no dump was written"
    return 1
  fi
  # Read the whole archive back: the table of contents, then every data block.
  if ! pg_restore --list "$partial" >/dev/null || ! pg_restore --file=/dev/null "$partial"; then
    rm -f -- "$partial"
    failed "the new dump does not read back; it was discarded"
    return 1
  fi
  # Its files, before it is given its name: a backup is the dump together with them. Where
  # they cannot all be copied and checked, there is no new backup, and nothing older goes.
  if ! copy_files "$STAMP" "$partial"; then
    rm -f -- "$partial" "$list.partial"
    return 1
  fi
  # Reading it back proved the bytes, not that the disk has them: pg_restore read them from
  # memory. A dump the disk did not take (it is full, or failing) is not a backup, and no older
  # dump may be deleted on its account.
  if ! sync "$partial"; then
    rm -f -- "$partial" "$list.partial"
    failed "the new dump could not be written through to the disk; it was discarded and no older dump was touched"
    return 1
  fi
  # The list first: a dump with its name always has its list beside it.
  if ! mv -- "$list.partial" "$list" || ! mv -- "$partial" "$final"; then
    rm -f -- "$partial" "$list.partial" "$list"
    failed "could not rename $partial"
    return 1
  fi
  # The new names have to be on the disk as well, before anything older goes.
  if ! sync "$DIR"; then
    failed "$final is written, but its name could not be written through to the disk; no older dump was deleted"
    return 1
  fi
  rm -f -- "$FAILURE"
  log "wrote $final ($(($(wc -c <"$final"))) bytes) with its files ($FILES_SAID)"
  # Only now, with a new backup whole and safely on the disk, may older ones go, and with
  # them the copies of the files that no list names any more.
  prune || log "ERROR: retention was not applied in full; old dumps or copies of files may be piling up"
  if [ ! -e "$final" ]; then
    log "ERROR: $final was pruned as soon as it was written: dumps with later names fill every tier. Were they stamped by a wrong clock? Rename or remove them."
    return 1
  fi
}

# Sets NEWEST and NEWEST_AGE (seconds) for the newest dump, ignoring any stamped in the future by
# a clock that was wrong; fails if there is none.
newest_age() {
  read_stamps
  local s t
  t=$(now)
  for s in ${STAMPS[@]+"${STAMPS[@]}"}; do
    epoch_of "$s"
    if [ "$EPOCH" -gt $((t + CLOCK_SLACK)) ]; then continue; fi
    NEWEST=$s
    NEWEST_AGE=$((t - EPOCH))
    return 0
  done
  return 1
}

tick() {
  # Someone is at work in the directory right now (a backup or a restore run by hand): not
  # this round.
  if running_now; then return 0; fi
  # No backup is due while the last one worked and the newest is whole and younger than the
  # interval. A failed attempt (by the loop, or by hand) is tried again, and so is one that
  # was cut off: its word is still in last-failure, or its half-written files are still
  # there. And a newest dump that is not whole (one from before files were backed up, one put
  # here without its list, one that has lost a copy) is no reason to wait: a whole backup is
  # taken now.
  if [ ! -s "$FAILURE" ] && [ -z "$(leftovers)" ] && newest_age &&
    [ "$NEWEST_AGE" -lt $((INTERVAL_MIN * 60)) ] && whole "$NEWEST"; then
    return 0
  fi
  take_dump
}

loop() {
  trap 'exit 0' TERM INT
  log "started: a dump every $INTERVAL_MIN min in $DIR"
  while :; do
    if bash "$0" tick; then sleep "$POLL_SECONDS" & else sleep $((RETRY_MIN * 60)) & fi
    wait $! || true
  done
}

# Unhealthy when the last backup failed or was cut off before it finished (at once: that is
# what last-failure is for), when dumps have stopped arriving, when the newest one is not whole (no list beside it, or a file its
# list names is not among the copies at its size), and when the retention settings are
# unreadable (dumps would then pile up, because nothing is deleted on a setting that cannot be
# trusted).
healthy() {
  if ! sh "$RETENTION" keep </dev/null; then
    echo "the retention settings are not valid: no dump is being deleted"
    return 1
  fi
  # A backup at work holds the directory's lock, and has said "started". Without the lock,
  # that word or a half-written file is what a run that was cut off left behind.
  local said="" running="" left
  if running_now; then running=1; fi
  if [ -s "$FAILURE" ]; then IFS= read -r said <"$FAILURE" || true; fi
  case "$said" in
    "") ;;
    "started "*)
      if [ -z "$running" ]; then
        echo "the last backup was interrupted: it started at ${said#started } and did not finish (the process was stopped, the container restarted or the machine went down part-way). Nothing needs doing by hand: the next round takes a new backup and clears away what that one left"
        return 1
      fi
      ;;
    *)
      echo "the last backup failed: $said"
      return 1
      ;;
  esac
  left=$(leftovers)
  if [ -z "$running" ] && [ -n "$left" ]; then
    echo "the last backup was interrupted: ${left%%$'\n'*} is half-written, and no backup is at work. Nothing needs doing by hand: the next round takes a new backup and clears it away"
    return 1
  fi
  if ! newest_age; then
    echo "no dump in $DIR yet"
    return 1
  fi
  if [ "$NEWEST_AGE" -gt $((MAX_AGE_MIN * 60)) ]; then
    echo "the newest dump, elochair-$NEWEST.dump, is $((NEWEST_AGE / 60)) min old (limit: $MAX_AGE_MIN)"
    return 1
  fi
  if [ ! -f "$DIR/elochair-$NEWEST.files" ]; then
    echo "the newest dump, elochair-$NEWEST.dump, is a database-only backup: no list of files is beside it (it was taken before files were backed up, or was put here without its .files)"
    return 1
  fi
  if ! whole "$NEWEST"; then
    echo "the newest backup is not whole: $LACKING, which elochair-$NEWEST.dump names, is missing from $STORE or is not the size it was"
    return 1
  fi
  echo "elochair-$NEWEST.dump is $((NEWEST_AGE / 60)) min old, with the $(pictures_in "$DIR/elochair-$NEWEST.files") files it names$(hashes_in "$DIR/elochair-$NEWEST.files")${running:+; a backup or a restore is at work now}"
  # What was set aside without its list is said too, and is no failure: it may be from before
  # files were backed up.
  local f
  for f in "$DIR"/*.dump; do
    [ -f "$f" ] || continue
    if [[ ${f##*/} =~ ^elochair- ]] || [ -f "${f%.dump}.files" ]; then continue; fi
    echo "note: ${f##*/} is a database-only backup: no list of files is beside it"
  done
  return 0
}

# What a dump has beside it, in a few words.
files_of() {
  if [ -f "${1%.dump}.files" ]; then
    printf '%d files%s' "$(pictures_in "${1%.dump}.files")" "$(hashes_in "${1%.dump}.files")"
  else
    printf 'database only'
  fi
}

list() {
  read_stamps
  local s f
  for s in ${STAMPS[@]+"${STAMPS[@]}"}; do
    f="$DIR/elochair-$s.dump"
    printf 'elochair-%s.dump  %d bytes  %s\n' "$s" "$(($(wc -c <"$f")))" "$(files_of "$f")"
  done
  # And what was set aside under a name of the operator's own: never pruned.
  for f in "$DIR"/*.dump; do
    [ -f "$f" ] || continue
    if [[ ${f##*/} =~ ^elochair- ]]; then continue; fi
    printf '%s  %d bytes  %s  (set aside)\n' "${f##*/}" "$(($(wc -c <"$f")))" "$(files_of "$f")"
  done
}

# Sets DUMP_FILE to the dump a restore names: "latest", a name in $DIR, or a path. Never a
# half-written file: a backup that did not finish is not a backup.
dump_named() {
  if [[ $1 == *.partial ]]; then
    log "ERROR: $1 is a half-written file, left by a backup that did not finish: it is not a backup, and nothing is restored from it"
    return 1
  fi
  if [ "$1" = latest ]; then
    read_stamps
    if [ ${#STAMPS[@]} -eq 0 ]; then
      log "ERROR: there is no dump in $DIR"
      return 1
    fi
    DUMP_FILE="$DIR/elochair-${STAMPS[0]}.dump"
  else
    case "$1" in
      */*) DUMP_FILE=$1 ;;
      *) DUMP_FILE="$DIR/$1" ;;
    esac
  fi
}

# Set a backup aside under a name of the operator's own, where retention never reaches it: the
# dump and the list of its files together. Every list in the directory keeps the copies of the
# files it names, so the files stay for as long as the list does; delete NAME.dump and
# NAME.files together when the backup is no longer wanted.
set_aside() {
  if [ $# -lt 1 ] || [ $# -gt 2 ]; then usage; fi
  local as=${1%.dump} list said
  if ! [[ $as =~ $ASIDE_RE ]] || [[ $as == elochair-* ]]; then
    log "ERROR: give the copy a name of letters, digits, '.', '_' and '-' that does not begin with elochair- (those are the scheduled backups, which are pruned)"
    return 64
  fi
  dump_named "${2:-latest}" || return 1
  if [ ! -f "$DUMP_FILE" ]; then
    log "ERROR: $DUMP_FILE is not there"
    return 1
  fi
  lock_dir || return 1
  if [ -e "$DIR/$as.dump" ] || [ -e "$DIR/$as.files" ]; then
    log "ERROR: $as.dump or $as.files is there already; choose another name"
    return 1
  fi
  list="${DUMP_FILE%.dump}.files"
  if [ -f "$list" ]; then
    # Only a whole backup is worth setting aside with its list.
    if ! said=$(sh "$PAIRS" missing "$DIR" "$list") || [ -n "$said" ]; then
      log "ERROR: ${DUMP_FILE##*/} is not whole (${said%%$'\n'*} is missing from $STORE or is not the size it was); nothing was set aside"
      return 1
    fi
    if ! cp -- "$list" "$DIR/$as.files.partial"; then
      rm -f -- "$DIR/$as.files.partial"
      log "ERROR: could not copy the list of files; nothing was set aside"
      return 1
    fi
  fi
  if ! cp -- "$DUMP_FILE" "$DIR/$as.dump.partial" || ! sync "$DIR/$as.dump.partial" ||
    { [ -f "$list" ] && ! mv -- "$DIR/$as.files.partial" "$DIR/$as.files"; } ||
    ! mv -- "$DIR/$as.dump.partial" "$DIR/$as.dump" || ! sync "$DIR"; then
    rm -f -- "$DIR/$as.dump.partial" "$DIR/$as.files.partial" "$DIR/$as.files" "$DIR/$as.dump"
    log "ERROR: could not copy ${DUMP_FILE##*/}; nothing was set aside"
    return 1
  fi
  if [ -f "$list" ]; then
    log "set aside ${DUMP_FILE##*/} as $as.dump, with $as.files (the $(pictures_in "$list") files it names stay among the copies for as long as $as.files is there). Delete the two together when you no longer want them."
  else
    log "set aside ${DUMP_FILE##*/} as $as.dump. It is a database-only backup: no list of files was beside it, so it keeps no file."
  fi
}

# Read every file the backups name, or the one backup $1 names, and hold it to its size and to
# the SHA-256 in its list: the one command that proves the copies, and the thing to run before
# a backup is trusted. It reads and changes nothing; backup-files.sh prints what is wrong.
verify() {
  [ $# -le 1 ] || usage
  local list="" rc=0
  if [ ! -d "$DIR" ]; then
    log "ERROR: there is no backup directory at $DIR"
    return 1
  fi
  if [ $# -eq 1 ]; then
    dump_named "$1" || return 1
    list="${DUMP_FILE%.dump}.files"
    if [ ! -f "$DUMP_FILE" ]; then
      log "ERROR: $DUMP_FILE is not there"
      return 1
    fi
    if [ ! -f "$list" ]; then
      log "ERROR: $DUMP_FILE is a database-only backup: no list of files is beside it, so nothing says which files are its own. Nothing was checked"
      return 1
    fi
  fi
  # Not beside a backup or a prune, which would take a copy away while it is read.
  lock_dir || return 1
  sh "$PAIRS" verify "$DIR" ${list:+"$list"} || rc=$?
  case "$rc" in
    0) log "verified: every copy named above is there, at its size, and is the file its list names wherever the list has a SHA-256 for it" ;;
    1) log "NOT VERIFIED: see the lines above. What to do about a copy that is missing or is not the file its list names is in deploy/README.md (\"A copy that is not the file its list names\")" ;;
    *) log "ERROR: the copies could not be checked (status $rc)" ;;
  esac
  return "$rc"
}

# Put back the files a dump names: every one its list holds that the app's directory lacks,
# from the copies. Nothing that is there is replaced or removed: a file added since the dump
# has no row once the database is restored, and the app clears it away itself a day later.
# What is put back is held to the SHA-256 in the list, where the list has one, as it lies in
# the app's directory under a temporary name: one that is not the file the list names is
# taken away again, never given its name, and the command fails.
restore_files() {
  [ $# -eq 1 ] || usage
  if [ -z "$FILES" ] || [ ! -d "$FILES" ] || [ ! -w "$FILES" ]; then
    log "ERROR: FILES_DIR (${FILES:-not set}) is not a directory this can write to. Run it as the restore-files service: docker compose run --rm restore-files $1"
    return 1
  fi
  dump_named "$1" || return 1
  local list="${DUMP_FILE%.dump}.files" name size sum rest partial
  local restored=0 hashed=0 there=0 missing=0
  if [ ! -f "$DUMP_FILE" ]; then
    log "ERROR: $DUMP_FILE is not there"
    return 1
  fi
  if [ ! -f "$list" ]; then
    log "ERROR: $DUMP_FILE is a database-only backup: no list of files is beside it (it was taken before files were backed up, or was copied here without its .files). Nothing was put back"
    return 1
  fi
  lock_dir || return 1
  while read -r name size sum rest; do
    if ! [[ $name =~ $FILE_RE ]] || ! [[ $size =~ ^[0-9]+$ ]] || [ -n "$rest" ]; then continue; fi
    # A third word is the file's SHA-256, and nothing else: a file is not put back on the
    # word of a line that cannot be read, and that is said.
    if [ -n "$sum" ] && ! [[ $sum =~ ^[0-9a-f]{64}$ ]]; then
      log "ERROR: the line for $name in ${list##*/} cannot be read: what follows its size is not a SHA-256"
      missing=$((missing + 1))
      continue
    fi
    if [ -e "$FILES/$name" ]; then
      there=$((there + 1))
      continue
    fi
    if [ ! -f "$STORE/$name" ] || [ -L "$STORE/$name" ] ||
      [ "$(stat -c %s "$STORE/$name")" != "$size" ]; then
      log "ERROR: the copy of $name is missing from $STORE, or is not the size it was"
      missing=$((missing + 1))
      continue
    fi
    # Under the name the app gives a file it is still writing, so that one left half-way is
    # cleared away by the app, and then under its own.
    partial="$FILES/tmp-${name%%.*}"
    if ! cp -- "$STORE/$name" "$partial"; then
      rm -f -- "$partial"
      log "ERROR: could not put back $name"
      missing=$((missing + 1))
    elif [ -n "$sum" ] && ! same_file "$partial" "$sum"; then
      # Read where it now lies, before it has its name: the app never sees it.
      rm -f -- "$partial"
      log "ERROR: the copy of $name is not the file this backup names ($WHY): it was NOT put back, and $FILES is as it was for it"
      missing=$((missing + 1))
    elif chmod 644 "$partial" &&
      { [ "$(id -u)" != 0 ] || chown --reference="$FILES" "$partial"; } &&
      mv -- "$partial" "$FILES/$name"; then
      restored=$((restored + 1))
      if [ -n "$sum" ]; then hashed=$((hashed + 1)); fi
    else
      rm -f -- "$partial"
      log "ERROR: could not put back $name"
      missing=$((missing + 1))
    fi
  done <"$list"
  sync "$FILES" || true
  log "put back $restored files into $FILES ($hashed held to their SHA-256, $((restored - hashed)) known by size only); $there were there already, and were not read; $missing could not be put back"
  [ "$missing" -eq 0 ]
}

restore() {
  local into="" arg="" file
  while [ $# -gt 0 ]; do
    case "$1" in
      --into)
        [ $# -ge 2 ] || usage
        into=$2
        shift 2
        ;;
      -*) usage ;;
      *)
        arg=$1
        shift
        ;;
    esac
  done
  [ -n "$arg" ] || usage
  dump_named "$arg" || return 1
  file=$DUMP_FILE
  if ! [ -f "$file" ] || ! pg_restore --list "$file" >/dev/null; then
    log "ERROR: $file is not a readable dump"
    return 1
  fi
  lock_dir || return 1

  local live=${PGDATABASE:?PGDATABASE is not set} suffix target previous
  stamp_of "$(now)"
  suffix=$(printf '%s' "$STAMP" | tr 'TZ' 'tz')
  target=${into:-${live}_restoring_$suffix}
  previous=${live}_before_restore_$suffix

  # Restore into a new database first. A dump that fails to restore never touches the live one,
  # and the result holds exactly what the dump holds, with nothing left over from later.
  if ! createdb --no-password --maintenance-db=postgres --template=template0 "$target"; then
    log "ERROR: could not create the database $target"
    return 1
  fi
  if ! pg_restore --no-password --exit-on-error --dbname="$target" "$file"; then
    dropdb --no-password --maintenance-db=postgres --if-exists "$target" || true
    log "ERROR: $file did not restore; $live is untouched"
    return 1
  fi
  if [ -n "$into" ]; then
    log "restored $file into the database $target; $live is untouched"
    return 0
  fi
  # What to say of the dump's files once the database is in place.
  local files_note=" This was a database-only backup: no list of files is beside the dump, so restore-files can put nothing back for it."
  if [ -f "${file%.dump}.files" ]; then
    files_note=""
    if [ "$(pictures_in "${file%.dump}.files")" -gt 0 ]; then
      files_note=" This dump names files: put them back with: restore-files ${file##*/}"
    fi
  fi

  # Then swap the names. Both renames happen or neither does.
  local attempt
  for attempt in 1 2 3 4 5; do
    if psql --no-password --no-psqlrc --quiet --output=/dev/null --dbname=postgres \
      -v ON_ERROR_STOP=1 -v live="$live" -v target="$target" -v previous="$previous" <<'SQL'; then
SELECT pg_terminate_backend(pid) FROM pg_stat_activity
 WHERE datname IN (:'live', :'target') AND pid <> pg_backend_pid();
BEGIN;
ALTER DATABASE :"live" RENAME TO :"previous";
ALTER DATABASE :"target" RENAME TO :"live";
COMMIT;
SQL
      log "restored $file as $live. The database as it was is kept as $previous; drop it once you are sure of the restore.$files_note"
      return 0
    fi
    sleep "$attempt"
  done
  dropdb --no-password --maintenance-db=postgres --if-exists "$target" || true
  log "ERROR: could not swap the restored database in; $live is untouched. Is the app still running? Stop it and try again."
  return 1
}

case "${1:-}" in
  loop) loop ;;
  tick) tick ;;
  now) take_dump ;;
  list) list ;;
  healthy) healthy ;;
  verify)
    shift
    verify "$@"
    ;;
  set-aside)
    shift
    set_aside "$@"
    ;;
  prune)
    shift
    # A prune run by hand deletes, so it takes the lock that a dump and a restore take, and waits
    # for them. The lock is taken here and not in prune(): a dump prunes while it already holds
    # it. --dry-run only reads, so it waits for nobody.
    if [ "${1:-}" != --dry-run ]; then
      # No directory yet means nothing to prune, and nothing to lock: stop here. Going on would
      # be a prune without the lock, beside the first dump if that creates the directory now.
      if [ ! -d "$DIR" ]; then
        log "no backup directory at $DIR yet: nothing to prune"
        exit 0
      fi
      lock_dir || exit 1
    fi
    prune "$@"
    ;;
  restore)
    shift
    restore "$@"
    ;;
  restore-files)
    shift
    restore_files "$@"
    ;;
  *) usage ;;
esac
