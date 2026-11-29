#!/usr/bin/env bash
# Convert one or more .pub files to PDF with LibreOffice, using the
# patched libmspub from import/libmspub instead of the system one.
# Usage: tools/convert.sh FILE.pub [FILE.pub ...] OUTDIR
set -euo pipefail
if [ "$#" -lt 2 ]; then
  echo "usage: $0 FILE.pub [FILE.pub ...] OUTDIR" >&2
  exit 1
fi
root="$(cd "$(dirname "$0")/.." && pwd)"
libdir="$root/import/libmspub/src/lib/.libs"
if [ ! -e "$libdir/libmspub-0.1.so.1" ]; then
  echo "patched libmspub not built yet: run ./autogen.sh && ./configure && make in import/libmspub" >&2
  exit 1
fi
outdir="${*: -1}"
mkdir -p "$outdir"
LD_LIBRARY_PATH="$libdir" soffice --headless --convert-to pdf --outdir "$outdir" "${@:1:$#-1}"
