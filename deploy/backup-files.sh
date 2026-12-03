#!/bin/sh
# Which copies of proposals' files a backup directory no longer needs.
#
# Beside each database dump, backup.sh writes a list of the files that dump may name
# (elochair-<stamp>.files, one name on each line) and keeps one copy of each file in files/.
# A copy is needed for as long as a list names it, and a list goes with its dump. This says
# which copies no list names any more. The server's own backups and a copy kept on another
# machine both use it, so that the two keep the same files.
#
# It reads the directory and deletes nothing itself:
#   backup-files.sh unused DIR    prints the names in DIR/files that no list in DIR names
#
# A name is 32 hexadecimal digits and .jpg, .png or .webp, as the app names a file. Anything
# else in files/ is somebody else's: it is never printed, so delete only what this prints.
# With no list at all in DIR it prints nothing: nothing says what may go, so nothing goes.
#
# POSIX sh, sed and awk only: it has to give the same answer under busybox (the rclone
# image) and under dash with mawk (the postgres image).
set -eu

if [ "${1:-}" != unused ] || [ $# -ne 2 ]; then
  echo "usage: backup-files.sh unused DIR" >&2
  exit 64
fi
dir=$2
[ -d "$dir/files" ] || exit 0

# "K name" for every name a list keeps, then "S name" for every copy there is. awk sees the
# kept names first, and prints the copies that are not among them.
{
  for list in "$dir"/elochair-*.files; do
    [ -f "$list" ] || continue
    echo "L"
    sed 's/^/K /' "$list"
  done
  for copy in "$dir"/files/*; do
    [ -f "$copy" ] || continue
    echo "S ${copy##*/}"
  done
} | LC_ALL=C awk '
  function ours(name) {
    return name ~ /^[0-9a-f]+[.](jpg|png|webp)$/ && index(name, ".") == 33
  }
  $1 == "L" { lists++; next }
  $1 == "K" { keep[$2] = 1; next }
  $1 == "S" && NF == 2 && lists > 0 && ours($2) && !($2 in keep) { print $2 }
'
