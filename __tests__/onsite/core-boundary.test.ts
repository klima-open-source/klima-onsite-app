/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const root = path.resolve(__dirname, '..', '..');
const webApp = path.join(root, 'web', 'app');

// The shared modules of spec 4.1 live in tsconfig.shared.json, which is also
// what typechecks them under the React Native config: one list for both.
const config = ts.readConfigFile(
  path.join(root, 'tsconfig.shared.json'),
  ts.sys.readFile,
).config as { files: string[] };
const SHARED_FILES = config.files
  .filter(file => file.startsWith('web/app/'))
  .map(file => path.join(root, file));

const ALLOWED_PACKAGES = new Set(['zod', 'ofetch']);

const FORBIDDEN_IMPORTS = [
  /^vue(\/|$)/,
  /^nuxt/,
  /^#app/,
  /^#imports/,
  /^h3(\/|$)/,
  /^@vueuse\//,
  /^~\/composables\//,
  /^~\/core\/service/,
  /^~\/core\/api/,
  /\/storage\//,
  /background-sync/,
  /\/photo/,
  /\/services\//,
  /^~~\//,
];

const IMPORT_PATTERN = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;

function isForbidden(specifier: string): boolean {
  return FORBIDDEN_IMPORTS.some(pattern => pattern.test(specifier));
}

function resolveLocal(from: string, specifier: string): string | null {
  const base = specifier.startsWith('~/')
    ? path.join(webApp, specifier.slice(2))
    : path.resolve(path.dirname(from), specifier);
  for (const candidate of [`${base}.ts`, path.join(base, 'index.ts')]) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/** Every import reached from the shared modules, with who imported it. */
function reachedImports(): { from: string; specifier: string }[] {
  const seen = new Set<string>();
  const queue = [...SHARED_FILES];
  const found: { from: string; specifier: string }[] = [];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(IMPORT_PATTERN)) {
      const specifier = match[1];
      found.push({ from: path.relative(webApp, file), specifier });
      if (specifier.startsWith('~/') || specifier.startsWith('.')) {
        const next = resolveLocal(file, specifier);
        if (next) {
          queue.push(next);
        }
      }
    }
  }
  return found;
}

function isPackage(specifier: string): boolean {
  return (
    !specifier.startsWith('~') &&
    !specifier.startsWith('.') &&
    !specifier.startsWith('#')
  );
}

describe('shared core boundary', () => {
  it('every shared module imports only shared modules or packages', () => {
    const imports = reachedImports();
    const forbidden = imports.filter(({ specifier }) => isForbidden(specifier));
    const unknownPackages = imports.filter(
      ({ specifier }) =>
        isPackage(specifier) && !ALLOWED_PACKAGES.has(specifier.split('/')[0]),
    );
    expect(forbidden.map(i => `${i.from} -> ${i.specifier}`)).toEqual([]);
    expect(unknownPackages.map(i => `${i.from} -> ${i.specifier}`)).toEqual([]);
  });

  it('every shared module loads without a DOM', () => {
    // The React Native Jest setup aliases `window` to the global object; what
    // must be absent is the DOM itself.
    expect(typeof (globalThis as { document?: unknown }).document).toBe(
      'undefined',
    );
    for (const file of SHARED_FILES) {
      expect(() => require(file)).not.toThrow();
    }
  });
});
