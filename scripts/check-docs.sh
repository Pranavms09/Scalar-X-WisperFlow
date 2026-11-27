#!/usr/bin/env bash
# Checks Markdown word counts against the caps in CLAUDE.md. Exit 1 if any file is over.
cd "$(dirname "$0")/.." || exit 1
status=0
while read -r file cap; do
  [ -f "$file" ] || { echo "MISSING $file"; status=1; continue; }
  words=$(wc -w < "$file")
  if [ "$words" -gt "$cap" ]; then echo "OVER    $file $words/$cap"; status=1; else echo "ok      $file $words/$cap"; fi
done <<'LIST'
CLAUDE.md 800
MEMORY.md 400
architecture.md 1200
progress.md 500
docs/PRD.md 1500
docs/TRD.md 1500
docs/UI-UX.md 1200
docs/DB-SCHEMA.md 1000
docs/SECURITY.md 1000
docs/DESIGN.md 1200
docs/README.md 300
docs/DOCUMENTATION-CHECKLIST.md 300
LIST
exit $status
