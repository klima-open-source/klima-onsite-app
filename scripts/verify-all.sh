#!/usr/bin/env bash
# Verifica las dos mitades: la app nativa (raíz) y Klima web/servidor (web/).
# Uso: scripts/verify-all.sh [--db] [--build]
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
cd "$root"
npm run lint
npm run typecheck
npm test -- --runInBand
cd "$root/web"
bun run lint
bun run typecheck
bun run test
for arg in "$@"; do
  case "$arg" in
    --db) ./scripts/test-db.sh ;;
    --build) bun run build ;;
  esac
done
echo "verify-all: todo en verde"
