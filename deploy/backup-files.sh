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
# The server's own backups and a copy kept on another machine both use this, so that the two
# keep the same dumps and the same files. It reads the directory and deletes nothing itself:
#
#   backup-files.sh unused DIR         the names in DIR/files that no list in DIR names
#   backup-files.sh missing DIR LIST   the files LIST names that DIR/files lacks, or holds at
#                                      another size (a line it cannot read is printed as it is)
#   backup-files.sh complete DIR       the lists in DIR, by name, whose files are all there
#   backup-files.sh prune DIR          the dumps in DIR that the retention policy lets go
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
# POSIX sh, ls, sed and awk only: it has to give the same answer under busybox (the rclone
# image) and under dash with mawk (the postgres image).
set -eu

usage() {
  echo "usage: backup-files.sh unused DIR | missing DIR LIST | complete DIR | prune DIR" >&2
  exit 64
}

mode="${1:-}"
case "$mode" in
  unused | complete | prune) [ $# -eq 2 ] || usage ;;
  missing) [ $# -eq 3 ] || usage ;;
  *) usage ;;
esac
dir=$2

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
    function close_list() {
      if (list != "" && whole && mode == "complete") print list
    }
    $1 == "S" { if (NF == 3 && ours($2)) { size[$2] = $3; copy[++copies] = $2 }; next }
    $1 == "L" { close_list(); list = $2; whole = 1; lists++; next }
    $1 == "K" {
      keep[$2] = 1
      if (NF == 3 && ours($2) && $3 ~ /^[0-9]+$/ && ($2 in size) && size[$2] "" == $3 "") next
      whole = 0
      if (mode == "missing") print (NF >= 2 ? $2 : "(an empty line)")
      next
    }
    END {
      close_list()
      if (mode == "unused" && lists > 0)
        for (i = 1; i <= copies; i++) if (!(copy[i] in keep)) print copy[i]
    }
  '
}

case "$mode" in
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
      { copies; lists; } | answer complete | sed -n 's/^\(elochair-.*\)[.]files$/W \1.dump/p'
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
