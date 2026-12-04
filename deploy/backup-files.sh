#!/bin/sh
# Which backups in a directory are whole, and what it no longer needs.
#
# A backup is a database dump TOGETHER with the files its rows name (the pictures people added
# to proposals, and the small copy of each). Beside each dump, backup.sh writes the list of
# those files under the dump's name with the ending .files: one line for each file, its name,
# a space, its size in bytes, a space, and its SHA-256 (sixty-four hexadecimal digits), which
# is the app's own record of what it stored, read out of the dump with the row. A line with a
# name and a size alone is a line too: a list from before the SHA-256 was written, or a file
# whose row had none yet. Such a file is known by its size only, and "complete" and "verify"
# say so. One copy of each file is kept in files/. A backup is whole when its list is there
# and every file the list names is in files/ at that size. A dump with no list beside it is a
# database-only backup: it says nothing about files, and keeps none.
#
# The server's own backups and a copy kept on another machine both use this, so that the two
# keep the same dumps and the same files. It reads the directory and deletes nothing itself:
#
#   backup-files.sh unused DIR         the names in DIR/files that no list in DIR names
#   backup-files.sh missing DIR LIST   the files LIST names that DIR/files lacks, or holds at
#                                      another size (a line it cannot read is printed as it is)
#   backup-files.sh complete DIR       the lists in DIR, by name, whose files are all there at
#                                      their sizes; after each name "sha256" where the list has
#                                      a SHA-256 for every file it names, and "size" where one
#                                      of its files is known by its size only
#   backup-files.sh prune DIR          the dumps in DIR that the retention policy lets go
#   backup-files.sh verify DIR [LIST]  READ every file that the lists in DIR name (or LIST
#                                      alone) and hold it to its size and its SHA-256: what is
#                                      wrong is printed, and it fails (see below)
#   backup-files.sh sha256 FILE        the SHA-256 of FILE, as "verify" computes it
#
# "unused", "missing", "complete" and "prune" go by names and sizes and never open a file: they
# cost the same however much the files hold, and are run every minute and every hour. "verify"
# is the one command that reads the files, each once however many lists name it. It prints a
# line for each list ("whole" or "NOT WHOLE", how many of its copies were checked by SHA-256
# and how many by size only) and, above it, a line for each copy that is missing, is not the
# size the list says, is not the file the list names (its SHA-256 differs) or cannot be read.
# It ends with status 0 only when every list it read is whole; with 1 otherwise, and where
# there is no list at all (nothing says what should be there, so nothing was checked). Run it
# before a backup is trusted, and after one was pulled to another machine.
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
# name it prints together with its list; with a setting it cannot read it prints nothing and
# fails, and nothing may be deleted.
#
# A file's name is 32 hexadecimal digits and .jpg, .png or .webp (a picture, as the app names
# one) or the same digits and -small.webp (its small copy). Anything else in files/ is
# somebody else's: it is never printed, so delete only what this prints.
#
# POSIX sh, ls, sed and awk only, and sha256sum or shasum for "verify": it has to give the
# same answer under busybox (the rclone image) and under dash with mawk (the postgres image).
set -eu

usage() {
  echo "usage: backup-files.sh unused DIR | missing DIR LIST | complete DIR | prune DIR | verify DIR [LIST] | sha256 FILE" >&2
  exit 64
}

mode="${1:-}"
case "$mode" in
  unused | complete | prune | sha256) [ $# -eq 2 ] || usage ;;
  missing) [ $# -eq 3 ] || usage ;;
  verify) [ $# -eq 2 ] || [ $# -eq 3 ] || usage ;;
  *) usage ;;
esac
dir=$2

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

# "L name" and then "K line" for every line of one list.
lines_of() {
  echo "L ${1##*/}"
  sed 's/^/K /' "$1"
}

lists() {
  for list in "$dir"/*.files; do
    [ -f "$list" ] || continue
    lines_of "$list"
  done
}

# The one reading of lists and copies, for every command.
answer() {
  LC_ALL=C awk -v mode="$1" '
    function ours(name) {
      if (name ~ /^[0-9a-f]+[.](jpg|png|webp)$/) return index(name, ".") == 33
      return name ~ /^[0-9a-f]+-small[.]webp$/ && index(name, "-") == 33
    }
    function sha256(word) { return word ~ /^[0-9a-f]+$/ && length(word) == 64 }
    function close_list() {
      if (list == "") return
      if (mode == "complete" && whole) print list, (sized ? "size" : "sha256")
      if (mode == "verify") {
        print list ": " (whole ? "whole" : "NOT WHOLE") ": " named " copies, " hashed " checked by SHA-256, " sized " by size only, " (named - hashed - sized) " wrong"
        if (!whole) bad = 1
      }
    }
    $1 == "S" { if (NF == 3 && ours($2)) { size[$2] = $3; copy[++copies] = $2 }; next }
    # What "verify" read: the SHA-256 of a copy, or "unreadable".
    $1 == "H" { if (NF == 3) sum[$2] = $3; next }
    $1 == "L" { close_list(); list = $2; whole = 1; named = 0; hashed = 0; sized = 0; lists++; next }
    $1 == "K" {
      keep[$2] = 1
      named++
      # A name and a size, or a name, a size and a SHA-256: nothing else is a line.
      line = ours($2) && $3 ~ /^[0-9]+$/ && (NF == 3 || (NF == 4 && sha256($4)))
      if (line && ($2 in size) && size[$2] "" == $3 "") {
        if (NF == 3) { sized++; next }
        if (mode == "readable") { if (!($2 in asked)) { asked[$2] = 1; print $2 }; next }
        # As words, never as numbers: a SHA-256 that happens to hold digits only is one too.
        if (mode != "verify" || sum[$2] "" == $4 "") { hashed++; next }
        whole = 0
        print list ": " $2 (sum[$2] == "unreadable" ? " could not be read" : " is not the file the list names: its SHA-256 differs")
        next
      }
      whole = 0
      if (mode == "missing") print (NF >= 2 ? $2 : "(an empty line)")
      if (mode == "verify") {
        if (!line) print list ": a line that cannot be read: " substr($0, 3)
        else if (!($2 in size)) print list ": " $2 " is missing"
        else print list ": " $2 " is " size[$2] " bytes, and the list says " $3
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
    # Every copy that a list names with a SHA-256, and that is there at the size the list
    # says, is read: once, however many lists name it.
    sums=$({ copies; wanted; } | answer readable | while IFS= read -r name; do
      if sum=$(sum_of "$dir/files/$name"); then echo "H $name $sum"; else echo "H $name unreadable"; fi
    done)
    { copies; printf '%s\n' "$sums"; wanted; } | answer verify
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
    retention="${BACKUP_RETENTION_SCRIPT:-$(dirname "$0")/backup-retention.sh}"
    all=$(for dump in "$dir"/elochair-*.dump; do
      [ -f "$dump" ] || continue
      echo "${dump##*/}"
    done)
    # The whole backups: a list that is complete, of a dump that is there.
    whole=$({
      echo "$all" | sed 's/^/D /'
      { copies; lists; } | answer complete | sed -n 's/^\(elochair-.*\)[.]files [a-z0-9]*$/W \1.dump/p'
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
