#!/bin/sh
# Which backups in a directory are whole, and what it no longer needs.
#
# A backup is a database dump TOGETHER with the files its rows name (the pictures people added
# to proposals, and the small copy of each). Beside each dump, backup.sh writes the list of
# those files under the dump's name with the ending .files: one line for each file, its name,
# a space, and its size in bytes. One copy of each file is kept in files/. A backup is whole
# when its list is there and every file the list names is in files/ at that size. A dump with
# no list beside it is a database-only backup: it says nothing about files, and keeps none.
#
# Beside the list, under the same name with the ending .sha256, is its COMPANION: the SHA-256
# of each of those files as the app recorded it when it stored the file, read out of the dump
# with the row. It is written as every checksum tool writes and reads it,
#
#   <sixty-four hexadecimal digits><two spaces>files/<the file's name>
#
# so that a backup can be checked with a stock tool from inside the directory, without this
# script:  sha256sum -c elochair-20270214T230000Z.sha256
# The list is what it always was, and every version of these scripts reads it. A companion
# names files of its own list and no others, each once: a backup whose companion says anything
# else is not whole. A file the list names and the companion does not (its row had no SHA-256
# yet) is known by its size only, and so is every file of a list with no companion (a backup
# from before the SHA-256, or one copied here without it). "complete" and "verify" say how
# many are.
#
# The server's own backups and a copy kept on another machine both use this, so that the two
# keep the same dumps and the same files. It deletes nothing itself:
#
#   backup-files.sh unused DIR         the names in DIR/files that no list in DIR names
#   backup-files.sh missing DIR LIST   the files LIST names that DIR/files lacks, or holds at
#                                      another size (a line it cannot read is printed as it
#                                      is, and so is what is wrong with the companion)
#   backup-files.sh complete DIR       the lists in DIR, by name, whose files are all there at
#                                      their sizes. It goes BY SIZE and opens no file, and
#                                      says so after each name: "by-size sha256:3/4" is a list
#                                      of four files whose companion has a SHA-256 for three
#   backup-files.sh prune DIR          the dumps in DIR that the retention policy lets go
#   backup-files.sh verify DIR [LIST]  READ every file that the lists in DIR name (or LIST
#                                      alone) and hold it to its size and its SHA-256: what is
#                                      wrong is printed and recorded, and it fails (see below)
#   backup-files.sh damaged DIR        the copies on record as wrong (see below), one a line
#   backup-files.sh sha256 FILE        the SHA-256 of FILE, as "verify" computes it
#
# "unused", "missing", "complete", "prune" and "damaged" go by names and sizes and never open
# a file: they cost the same however much the files hold, and are run every minute and every
# hour. "verify" is the one command that reads the files, each once however many lists name
# it. It prints a line for each list ("whole" or "NOT WHOLE", how many of its copies were
# checked by SHA-256 and how many by size only) and, above it, a line for each copy that is
# missing, is not the size the list says, is not the file the list names (its SHA-256 differs)
# or cannot be read, and for each line of a list or of a companion that it cannot read. It
# ends with status 0 only when every list it read is whole; with 1 otherwise, and where there
# is no list at all (nothing says what should be there, so nothing was checked). Run it before
# a backup is trusted, and after one was pulled to another machine.
#
# WHAT A CHECK FOUND WRONG IS WRITTEN DOWN, in DIR/damaged: a line for each copy that is there
# and is not what a list says of it: the copy's name, the kind of thing that is wrong
# ("sha256:", "size:" or "unreadable:"), and what was found. While a line stands for a copy
# that is there, "prune" prints nothing and fails with status 75 (nothing may be deleted: a
# backup that holds a damaged copy must not take a good one's place), and backup.sh reports
# the backups unhealthy. A line goes
#   - when "verify" of every list (no LIST) READS that copy and finds it the file its lists
#     name; a line that says "size:" also when such a check finds the copy the size every list
#     says, where no companion has a SHA-256 to read it for;
#   - when the copy itself is taken away: what was wrong is gone with it.
# A "verify" of one LIST adds lines and takes none away: another list may say otherwise of
# the same copy. Where DIR cannot be written to, "verify" says that nothing was recorded, and
# fails as it would have.
#
# The SHA-256 is computed by sha256sum (coreutils in the postgres image, busybox in the rclone
# image, any Linux machine), or by shasum where that is missing (macOS). Where neither is
# installed "verify" and "sha256" print why and fail with status 69, and nothing is ever taken
# for checked.
#
# "unused" reads EVERY list in DIR, whatever it is called: a backup set aside under a name of
# the operator's own (before-the-deadline.dump with before-the-deadline.files) keeps its files
# for as long as its list is there. With no list at all it prints nothing: nothing says what
# may go, so nothing goes.
#
# "prune" applies the policy of backup-retention.sh (beside this file, or the path in
# BACKUP_RETENTION_SCRIPT) so that a backup that is not whole never counts as the newest good
# one. The whole backups are held to the policy among themselves: one goes only when a newer
# WHOLE backup takes its place. The other dumps (database-only ones from before files were
# backed up, one whose files have not all arrived yet) are held to the policy among all the
# dumps, so they age out as they always did and never push a whole backup out. Delete each
# name it prints together with its list and its companion; with a setting it cannot read it
# prints nothing and fails, and nothing may be deleted.
#
# A file's name is 32 hexadecimal digits and .jpg, .png or .webp (a picture, as the app names
# one) or the same digits and -small.webp (its small copy). Anything else in files/ is
# somebody else's: it is never printed, so delete only what this prints.
#
# POSIX sh, ls, sed and awk only, and sha256sum or shasum for "verify": it has to give the
# same answer under busybox (the rclone image) and under dash with mawk (the postgres image).
set -eu

usage() {
  echo "usage: backup-files.sh unused DIR | missing DIR LIST | complete DIR | prune DIR | verify DIR [LIST] | damaged DIR | sha256 FILE" >&2
  exit 64
}

mode="${1:-}"
case "$mode" in
  unused | complete | prune | damaged | sha256) [ $# -eq 2 ] || usage ;;
  missing) [ $# -eq 3 ] || usage ;;
  verify) [ $# -eq 2 ] || [ $# -eq 3 ] || usage ;;
  *) usage ;;
esac
dir=$2
# What a check found wrong: "name what-is-wrong" for each copy.
record="$dir/damaged"

# Whether anything here can compute a SHA-256; and the plain refusal where nothing can.
can_hash() { command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1; }
cannot_hash() {
  echo "backup-files: neither sha256sum nor shasum is installed here, so no SHA-256 can be computed: nothing was checked" >&2
  exit 69
}

# The SHA-256 of the file at $1, as sixty-four hexadecimal digits. Fails, and prints nothing,
# where the file cannot be read or what the tool said is not a SHA-256.
sum_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sum=$(sha256sum 2>/dev/null <"$1") || return 1
  else
    sum=$(shasum -a 256 2>/dev/null <"$1") || return 1
  fi
  sum=${sum%% *}
  case "$sum" in
    "" | *[!0-9a-f]*) return 1 ;;
  esac
  [ "${#sum}" -eq 64 ] || return 1
  printf '%s\n' "$sum"
}

# "S name size" for every copy there is: regular files only, never a link. The long listing is
# the one thing every ls prints alike: the size is its fifth field and the name its last. A
# name with a space in it has more fields than nine, and is passed over.
copies() {
  [ -d "$dir/files" ] || return 0
  # shellcheck disable=SC2012 # only names of the app's own shape are used; the rest is ignored
  LC_ALL=C TIME_STYLE=locale ls -ln -- "$dir/files" | awk '/^-/ && NF == 9 { print "S", $NF, $5 }'
}

# "L name", then "X line" for every line of the list's companion where it has one, and then
# "K line" for every line of the list. The companion of a list that is still being written
# (.files.partial) is the one being written with it.
lines_of() {
  echo "L ${1##*/}"
  case "$1" in
    *.files.partial) beside=${1%.files.partial}.sha256.partial ;;
    *) beside=${1%.files}.sha256 ;;
  esac
  if [ -f "$beside" ]; then sed 's/^/X /' "$beside"; fi
  sed 's/^/K /' "$1"
}

lists() {
  for list in "$dir"/*.files; do
    [ -f "$list" ] || continue
    lines_of "$list"
  done
}

# The copies on record as wrong that are still there, as the record has them. A line for a
# copy that is gone says nothing any more: what was wrong was taken away.
standing() {
  [ -f "$record" ] || return 0
  {
    copies
    sed 's/^/D /' "$record"
  } | awk '
    $1 == "S" { if (NF == 3) have[$2] = 1; next }
    $1 == "D" && NF >= 4 && ($2 in have) { print substr($0, 3) }
  '
}

# The one reading of lists, companions and copies, for every command.
answer() {
  LC_ALL=C awk -v mode="$1" '
    function ours(name) {
      if (name ~ /^[0-9a-f]+[.](jpg|png|webp)$/) return index(name, ".") == 33
      return name ~ /^[0-9a-f]+-small[.]webp$/ && index(name, "-") == 33
    }
    function sha256(word) { return word ~ /^[0-9a-f]+$/ && length(word) == 64 }
    # A copy that is there and is not what a list says of it: for the record, once.
    function wrong(name, kind, what) {
      if (mode == "verify" && !(name in recorded)) { recorded[name] = 1; print "#W " name " " kind ": " what }
    }
    function close_list(   name) {
      if (list == "") return
      # A companion names files of its own list.
      for (name in want) if (!(name in listed)) {
        whole = 0
        if (mode == "missing") print name
        if (mode == "verify") print list ": its .sha256 names " name ", which the list does not"
      }
      if (mode == "complete" && whole) print list, "by-size", "sha256:" hashed "/" named
      if (mode == "verify") {
        print list ": " (whole ? "whole" : "NOT WHOLE") ": " named " copies, " hashed " checked by SHA-256, " sized " by size only, " (named - hashed - sized) " wrong"
        if (!whole) bad = 1
      }
    }
    $1 == "S" { if (NF == 3 && ours($2)) { size[$2] = $3; copy[++copies] = $2 }; next }
    # What "verify" read: the SHA-256 of a copy, or "unreadable".
    $1 == "H" { if (NF == 3) sum[$2] = $3; next }
    $1 == "L" {
      close_list()
      list = $2; whole = 1; named = 0; hashed = 0; sized = 0; lists++
      split("", want); split("", listed)
      next
    }
    # A line of the companion: a SHA-256, two spaces, files/ and a name of the app, once.
    $1 == "X" {
      name = substr($3, 7)
      if (NF == 3 && $0 == "X " $2 "  " $3 && sha256($2) && substr($3, 1, 6) == "files/" && ours(name) && !(name in want)) {
        want[name] = $2
        next
      }
      whole = 0
      if (mode == "missing") print "(a line of its .sha256 that cannot be read)"
      if (mode == "verify") print list ": a line of its .sha256 that cannot be read: " substr($0, 3)
      next
    }
    $1 == "K" {
      keep[$2] = 1
      named++
      # A name and a size: nothing else is a line.
      line = NF == 3 && ours($2) && $3 ~ /^[0-9]+$/
      if (line) listed[$2] = 1
      if (line && ($2 in size) && size[$2] "" == $3 "") {
        if (!($2 in want)) {
          # The size this list says, and nothing to read it for: for the record.
          if (mode == "verify" && !($2 in bysize)) { bysize[$2] = 1; print "#S " $2 }
          sized++
          next
        }
        if (mode == "readable") { if (!($2 in asked)) { asked[$2] = 1; print $2 }; next }
        # As words, never as numbers: a SHA-256 that happens to hold digits only is one too.
        if (mode != "verify" || sum[$2] "" == want[$2] "") {
          # Read, and the file this list names: for the record.
          if (mode == "verify" && !($2 in right)) { right[$2] = 1; print "#R " $2 }
          hashed++
          next
        }
        whole = 0
        if (sum[$2] == "unreadable") {
          print list ": " $2 " could not be read"
          wrong($2, "unreadable", "could not be read (" list ")")
        } else {
          print list ": " $2 " is not the file the list names: its SHA-256 differs"
          wrong($2, "sha256", "is not the file " list " names")
        }
        next
      }
      whole = 0
      if (mode == "missing") print (NF >= 2 ? $2 : "(an empty line)")
      if (mode == "verify") {
        if (!line) print list ": a line that cannot be read: " (NF >= 2 ? substr($0, 3) : "(an empty line)")
        else if (!($2 in size)) print list ": " $2 " is missing"
        else {
          print list ": " $2 " is " size[$2] " bytes, and the list says " $3
          wrong($2, "size", "is " size[$2] " bytes, and " list " says " $3)
        }
      }
      next
    }
    END {
      close_list()
      if (mode == "unused" && lists > 0)
        for (i = 1; i <= copies; i++) if (!(copy[i] in keep)) print copy[i]
      if (mode == "verify") {
        if (lists == 0) {
          print "there is no list of files here: nothing says what should be there, and nothing was checked"
          exit 1
        }
        exit (bad ? 1 : 0)
      }
    }
  '
}

case "$mode" in
  sha256)
    can_hash || cannot_hash
    sum_of "$2" || {
      echo "backup-files: $2 could not be read" >&2
      exit 66
    }
    ;;
  verify)
    can_hash || cannot_hash
    only=${3:-}
    if [ -n "$only" ] && [ ! -f "$only" ]; then
      echo "backup-files: there is no list $only" >&2
      exit 66
    fi
    wanted() { if [ -n "$only" ]; then lines_of "$only"; else lists; fi; }
    # Every copy that a companion has a SHA-256 for, and that is there at the size its list
    # says, is read: once, however many lists name it.
    sums=$({ copies; wanted; } | answer readable | while IFS= read -r name; do
      if sum=$(sum_of "$dir/files/$name"); then echo "H $name $sum"; else echo "H $name unreadable"; fi
    done)
    if report=$({ copies; printf '%s\n' "$sums"; wanted; } | answer verify); then rc=0; else rc=$?; fi
    printf '%s\n' "$report" | sed '/^#[WRS] /d'
    # The record: what this found, and what stood before of the copies it did not clear.
    # Every list was read: a copy that was read and is the file its lists name is cleared,
    # and so is one on record for its size that is now the size every list says. One list
    # alone clears nothing: another may say otherwise of the same copy. And a line for a
    # copy that is no longer there goes, whatever was read.
    was=""
    if [ -f "$record" ]; then was=$(cat "$record"); fi
    next=$({
      copies | sed 's/^S /E /'
      printf '%s\n' "$report" | sed -n 's/^#W /W /p'
      if [ -z "$only" ]; then printf '%s\n' "$report" | sed -n 's/^#\([RS]\) /\1 /p'; fi
      printf '%s\n' "$was" | sed 's/^/O /'
    } | awk '
      $1 == "E" { there[$2] = 1; next }
      $1 == "W" { if (!($2 in found)) { found[$2] = substr($0, 3); order[++n] = $2 }; next }
      $1 == "R" { right[$2] = 1; next }
      $1 == "S" { sized[$2] = 1; next }
      # What stood stays as it was written, unless this cleared it or its copy is gone.
      $1 == "O" && NF >= 4 && !($2 in kept) && ($2 in there) {
        if (($2 in found) || (!($2 in right) && !($3 == "size:" && ($2 in sized)))) {
          kept[$2] = 1
          print substr($0, 3)
        }
        next
      }
      END { for (i = 1; i <= n; i++) if (!(order[i] in kept)) print found[order[i]] }
    ')
    if [ "$next" != "$was" ]; then
      if [ -n "$next" ]; then
        printf '%s\n' "$next" 2>/dev/null >"$record" || unrecorded=1
      else
        rm -f -- "$record" 2>/dev/null || unrecorded=1
      fi
      if [ -n "${unrecorded:-}" ]; then
        echo "backup-files: $record cannot be written, so what this found was NOT recorded (is the directory read-only here?)" >&2
      fi
    fi
    exit "$rc"
    ;;
  damaged)
    standing
    ;;
  unused)
    [ -d "$dir/files" ] || exit 0
    { copies; lists; } | answer unused
    ;;
  missing)
    [ -f "$3" ] || {
      echo "backup-files: there is no list $3" >&2
      exit 66
    }
    { copies; lines_of "$3"; } | answer missing
    ;;
  complete)
    { copies; lists; } | answer complete
    ;;
  prune)
    # Nothing goes while a copy is on record as wrong: a backup that holds it is no good one,
    # and must not take a good one's place.
    held=$(standing)
    if [ -n "$held" ]; then
      echo "backup-files: nothing may be pruned while a copy is on record as wrong: $(printf '%s\n' "$held" | sed -n 1p) (see $record)" >&2
      exit 75
    fi
    retention="${BACKUP_RETENTION_SCRIPT:-$(dirname "$0")/backup-retention.sh}"
    all=$(for dump in "$dir"/elochair-*.dump; do
      [ -f "$dump" ] || continue
      echo "${dump##*/}"
    done)
    # The whole backups: a list that is complete, of a dump that is there.
    whole=$({
      echo "$all" | sed 's/^/D /'
      { copies; lists; } | answer complete | sed -n 's/^\(elochair-.*\)[.]files by-size .*$/W \1.dump/p'
    } | awk '$1 == "D" { dump[$2] = 1 } $1 == "W" && ($2 in dump) { print $2 }')
    # The policy fails, and prints nothing, on a setting it cannot read: then so does this.
    among_whole=$(echo "$whole" | sh "$retention" prune) || exit 65
    among_all=$(echo "$all" | sh "$retention" prune) || exit 65
    {
      echo "$whole" | sed 's/^/W /'
      echo "$among_whole" | sed 's/^/G /'
      echo "$among_all" | sed 's/^/A /'
    } | awk '
      NF != 2 { next }
      $1 == "W" { whole[$2] = 1 }
      $1 == "G" { print $2 }
      $1 == "A" && !($2 in whole) { print $2 }
    ' | LC_ALL=C sort -ru
    ;;
esac
