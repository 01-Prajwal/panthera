#!/bin/sh
set -e
# Seed demo data only on first start, so later restarts keep operator edits.
if [ ! -f "$DB_PATH" ]; then
  node dist/seed.js
fi
exec node dist/index.js
