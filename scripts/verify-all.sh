#!/usr/bin/env bash
# Verifica las dos mitades: la app nativa (raíz) y Klima web/servidor (web/).
# Uso: scripts/verify-all.sh [--db] [--build]
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
cd "$root"
# Lo que un clon recién hecho todavía no tiene, dicho antes de que falle a medias.
missing=0
if [ ! -f src/facial/constants/backend.ts ]; then
  echo "Falta src/facial/constants/backend.ts (no va en git): cp src/facial/constants/backend.example.ts src/facial/constants/backend.ts" >&2
  missing=1
fi
[ -d node_modules ] || { echo "Falta instalar la app: npm ci" >&2; missing=1; }
[ -d web/node_modules ] || { echo "Falta instalar la web: (cd web && bun install)" >&2; missing=1; }
[ "$missing" = 0 ] || exit 1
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
