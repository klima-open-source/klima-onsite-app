#!/usr/bin/env bash
# Trae a web/ el árbol de un commit de klima-onsite, sin su historia.
# Uso: scripts/sync-web-snapshot.sh <ruta-al-repo-klima-onsite> <sha>
set -euo pipefail
# BLOQUEADO (TOyM.0): web/ es la fuente del servidor y tiene trabajo propio; rsync --delete lo borraría.
echo "scripts/sync-web-snapshot.sh está bloqueado: web/ ya es la fuente del servidor (TOyM.0). Trae cambios de klima-onsite con un parche de tres vías (git apply --3way --directory=web), no con este script." >&2
exit 1
src="$1"; sha="$2"
root="$(git rev-parse --show-toplevel)"
dest="$root/web"
full="$(git -C "$src" rev-parse --verify "$sha^{commit}")"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
git -C "$src" archive --format=tar "$full" | tar -x -C "$tmp"
# Herramientas de agentes: no son parte del producto.
rm -rf "$tmp/.agents" "$tmp/.claude" "$tmp/.mcp.json" "$tmp/skills-lock.json"
# Nunca deberían estar en git; si aparecen, no se copia nada.
if find "$tmp" \( -name '.env' -o -name '.env.*' ! -name '.env.example' -o -name '*.xlsx' -o -name '.superpowers' \) | grep -q .; then
  echo "La instantánea trae archivos prohibidos; no se copia." >&2
  exit 1
fi
mkdir -p "$dest"
rsync -a --delete \
  --exclude node_modules --exclude .nuxt --exclude .output --exclude .vercel --exclude .data \
  "$tmp"/ "$dest"/
printf '%s %s\n' "$full" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$dest/.klima-snapshot"
echo "web/ = klima-onsite@$full"
