#!/usr/bin/env node
/**
 * GET de sedes igual que la app (fetchAndSyncBranches / syncUbicaciones).
 * Usa BRANCH_LIST_ENDPOINT y BRANCH_LIST_AUTHORIZATION tal cual están en
 * src/facial/constants/backend.ts. No imprime el token.
 *
 * Uso: node scripts/probe-branch-list.js
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const backendPath = path.join(__dirname, '..', 'src', 'facial', 'constants', 'backend.ts');
const DEFAULT_RADIUS_METERS = 1500;

function loadBackend() {
  const source = fs.readFileSync(backendPath, 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const module = { exports: {} };
  const runner = new Function('exports', 'module', 'require', js);
  runner(module.exports, module, require);
  return module.exports.BACKEND;
}

function asList(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.results)) return raw.results;
  return null;
}

function mapSede(item) {
  const remoteId = String(item.id ?? item.pk ?? '');
  const nombre = String(item.name ?? item.nombre ?? remoteId);
  const lat = item.lat ?? item.latitude ?? item.latitud ?? null;
  const lng = item.lon ?? item.lng ?? item.longitude ?? item.longitud ?? null;
  const radio = item.radio_metros ?? item.radius ?? item.radio ?? null;
  return { remoteId, nombre, lat, lng, radio };
}

async function main() {
  if (!fs.existsSync(backendPath)) {
    console.error('No existe src/facial/constants/backend.ts');
    process.exit(1);
  }
  const backend = loadBackend();
  const endpoint = typeof backend.BRANCH_LIST_ENDPOINT === 'string' ? backend.BRANCH_LIST_ENDPOINT.trim() : '';
  const authorization = typeof backend.BRANCH_LIST_AUTHORIZATION === 'string'
    ? backend.BRANCH_LIST_AUTHORIZATION.trim()
    : '';
  if (!endpoint || !authorization) {
    console.error('Faltan BRANCH_LIST_ENDPOINT o BRANCH_LIST_AUTHORIZATION en backend.ts');
    process.exit(1);
  }

  console.log(`GET ${endpoint}`);
  const response = await fetch(endpoint, { headers: { Authorization: authorization } });
  const text = await response.text();
  console.log(`status ${response.status}`);
  if (!response.ok) {
    console.log(text.replace(/\s+/g, ' ').slice(0, 500));
    process.exit(1);
  }

  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    console.error('La respuesta no es JSON:');
    console.error(text.slice(0, 500));
    process.exit(1);
  }

  const list = asList(raw);
  if (!list) {
    const keys = raw && typeof raw === 'object' ? Object.keys(raw).join(', ') : typeof raw;
    console.error(`La app no sincronizaría nada. Se espera un array o { results }. Claves: ${keys}`);
    process.exit(1);
  }

  const sedes = list.map(mapSede).filter(sede => sede.remoteId);
  console.log(`sedes: ${sedes.length}`);
  for (const sede of sedes) {
    const radio = sede.radio == null ? `sin radio (geocerca ${DEFAULT_RADIUS_METERS} m)` : `${sede.radio} m`;
    const coords = sede.lat == null || sede.lng == null ? 'sin coordenadas' : `${sede.lat},${sede.lng}`;
    console.log(`- branch_id=${sede.remoteId} ${sede.nombre} ${coords} ${radio}`);
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
