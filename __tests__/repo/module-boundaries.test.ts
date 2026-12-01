/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

function specifiersOf(file: string): string[] {
  const source = fs.readFileSync(file, 'utf8');
  return [
    ...source.matchAll(
      /(?:from|import|require|mock)\s*\(?\s*['"]([^'"]+)['"]/g,
    ),
  ].map(match => match[1]);
}

/** `import type` / `export type` statements: they carry no code into the bundle. */
function typeOnlySpecifiersOf(file: string): Set<string> {
  const source = fs.readFileSync(file, 'utf8');
  return new Set(
    [
      ...source.matchAll(
        /(?:import|export)\s+type\b[^'";]*?from\s*['"]([^'"]+)['"]/g,
      ),
    ].map(match => match[1]),
  );
}

const SRC = path.join(root, 'src');
const inside = (target: string, dir: string) =>
  target === dir || target.startsWith(dir + path.sep);

/**
 * Where an import points. A relative path is resolved; `~/` (the web's code),
 * `~~/` and `@/` (src alias) are named by their alias; a package is `null`.
 */
function targetOf(file: string, specifier: string): string | null {
  if (specifier.startsWith('.')) {
    return path.resolve(path.dirname(file), specifier);
  }
  if (specifier.startsWith('@/')) return path.join(SRC, specifier.slice(2));
  if (specifier.startsWith('~/'))
    return path.join(root, 'web', 'app', specifier.slice(2));
  if (specifier.startsWith('~~/'))
    return path.join(root, 'web', specifier.slice(3));
  return null;
}

/** What `src/ui` may import (amendments §2.2): React, React Native, vector icons, safe area, itself. */
function isAllowedForUi(file: string, specifier: string): boolean {
  if (specifier.startsWith('.')) {
    const target = path.resolve(path.dirname(file), specifier);
    return target.startsWith(path.join(root, 'src', 'ui') + path.sep);
  }
  return (
    specifier === 'react' ||
    specifier === 'react-native' ||
    specifier.startsWith('react-native-vector-icons/') ||
    specifier === 'react-native-safe-area-context'
  );
}

describe('module boundaries', () => {
  it('src/ui imports only react, react-native, vector icons, safe area and itself', () => {
    const files = sourceFiles(path.join(root, 'src', 'ui'));
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.flatMap(file =>
      specifiersOf(file)
        .filter(specifier => !isAllowedForUi(file, specifier))
        .map(specifier => `${path.relative(root, file)} imports ${specifier}`),
    );
    expect(offenders).toEqual([]);
  });

  it('the rule rejects what it should', () => {
    const inUi = path.join(root, 'src', 'ui', 'X.tsx');
    for (const bad of [
      '~/core/errors',
      '../facial/FacialGate',
      '../onsite/auth/access',
      '../shell/texts',
      '../day/types',
      'react-native-paper',
      '@react-navigation/native',
    ]) {
      expect([bad, isAllowedForUi(inUi, bad)]).toEqual([bad, false]);
    }
    for (const good of [
      'react',
      'react-native',
      'react-native-vector-icons/Feather',
      'react-native-safe-area-context',
      './tokens',
    ]) {
      expect([good, isAllowedForUi(inUi, good)]).toEqual([good, true]);
    }
  });
});

const DAY = path.join(SRC, 'day');
const FACIAL = path.join(SRC, 'facial');
const UI = path.join(SRC, 'ui');

/** `src/day` (amendments §2.2) is pure TypeScript: it imports nothing, not even a package. */
function dayViolation(file: string, specifier: string): boolean {
  const target = targetOf(file, specifier);
  return target === null || !inside(target, DAY);
}

/** What the module already read before the migration: the app's own version, from `package.json`. */
const FACIAL_TODAY = path.join(root, 'package.json');

/** `src/facial`: what it imports today (packages, itself), plus `src/ui` and `src/day`. Never the Klima code. */
function facialViolation(file: string, specifier: string): boolean {
  if (specifier.startsWith('~/') || specifier.startsWith('~~/')) return true;
  const target = targetOf(file, specifier);
  if (target === null) return false;
  if (target === FACIAL_TODAY) return false;
  return !(inside(target, FACIAL) || inside(target, UI) || inside(target, DAY));
}

/** The only doors into the attendance module from the Klima code. */
const FACIAL_DOORS = [
  path.join(FACIAL, 'FacialGate'),
  path.join(FACIAL, 'navigation', 'FacialNavigator'),
  path.join(FACIAL, 'bridge'),
];
const FACIAL_TYPES_DOOR = path.join(FACIAL, 'navigation', 'types');

function reachesFacialThroughADoor(
  file: string,
  specifier: string,
  typeOnly: boolean,
): boolean {
  const target = targetOf(file, specifier);
  if (target === null || !inside(target, FACIAL)) return true;
  if (FACIAL_DOORS.includes(target)) return true;
  return target === FACIAL_TYPES_DOOR && typeOnly;
}

const BACKEND_CONFIG = path.join(FACIAL, 'constants', 'backend');

/** The attendance backend config holds the endpoints and tokens: only the module reads it. */
function readsBackendConfig(file: string, specifier: string): boolean {
  const target = targetOf(file, specifier);
  if (target !== null) return target === BACKEND_CONFIG;
  return /(^|\/)constants\/backend$/.test(specifier);
}

function violations(
  dir: string,
  broken: (file: string, specifier: string) => boolean,
): string[] {
  return sourceFiles(dir).flatMap(file =>
    specifiersOf(file)
      .filter(specifier => broken(file, specifier))
      .map(specifier => `${path.relative(root, file)} imports ${specifier}`),
  );
}

describe('module boundaries: src/day, src/facial and the Klima code', () => {
  it('src/day imports nothing', () => {
    const files = sourceFiles(DAY);
    expect(files.length).toBeGreaterThan(0);
    expect(violations(DAY, dayViolation)).toEqual([]);
  });

  it('the src/day rule rejects what it should', () => {
    const file = path.join(DAY, 'types.ts');
    for (const bad of [
      'react',
      'react-native',
      '../ui/tokens',
      '~/types/user',
      '../facial/bridge',
    ]) {
      expect([bad, dayViolation(file, bad)]).toEqual([bad, true]);
    }
    expect(dayViolation(file, './other')).toBe(false);
  });

  it('src/facial imports only itself, src/ui and src/day', () => {
    expect(sourceFiles(FACIAL).length).toBeGreaterThan(0);
    expect(violations(FACIAL, facialViolation)).toEqual([]);
  });

  it('the src/facial rule rejects what it should', () => {
    const file = path.join(FACIAL, 'services', 'X.ts');
    for (const bad of [
      '~/core/errors',
      '~~/shared/x',
      '../../onsite/auth/access',
      '../../shell/DiagnosticsScreen',
      '../../platform/polyfills',
      '../../../App',
      '../../../app.json',
      '@/onsite/auth/access',
    ]) {
      expect([bad, facialViolation(file, bad)]).toEqual([bad, true]);
    }
    for (const good of [
      'react-native',
      './DatabaseService',
      '../constants/backend',
      '../../ui/JText',
      '../../day/types',
      '@/ui/tokens',
      '../../../package.json',
    ]) {
      expect([good, facialViolation(file, good)]).toEqual([good, false]);
    }
  });

  it('src/onsite and src/shell reach src/facial only through the gate, the navigator, its types and the bridge', () => {
    const files = [
      ...sourceFiles(path.join(SRC, 'onsite')),
      ...sourceFiles(path.join(SRC, 'shell')),
    ];
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.flatMap(file => {
      const typeOnly = typeOnlySpecifiersOf(file);
      return specifiersOf(file)
        .filter(specifier => {
          const target = targetOf(file, specifier);
          if (target === null || !inside(target, FACIAL)) return false;
          return !reachesFacialThroughADoor(
            file,
            specifier,
            typeOnly.has(specifier),
          );
        })
        .map(specifier => `${path.relative(root, file)} imports ${specifier}`);
    });
    expect(offenders).toEqual([]);
  });

  it('the onsite/shell rule rejects what it should', () => {
    const file = path.join(SRC, 'shell', 'RootNavigator.tsx');
    for (const bad of [
      '../facial/services/DatabaseService',
      '../facial/services/SessionService',
      '../facial/screens/home/DashboardScreen',
      '../facial/utils/dateUtils',
      '../facial/constants/theme',
      '../facial/gate-texts',
      '@/facial/services/MLService',
    ]) {
      expect([bad, reachesFacialThroughADoor(file, bad, false)]).toEqual([
        bad,
        false,
      ]);
    }
    for (const good of [
      '../facial/FacialGate',
      '../facial/navigation/FacialNavigator',
      '../facial/bridge',
      '@/facial/bridge',
    ]) {
      expect([good, reachesFacialThroughADoor(file, good, false)]).toEqual([
        good,
        true,
      ]);
    }
    // The types of the navigator may cross, but only as types.
    const types = '../facial/navigation/types';
    expect(reachesFacialThroughADoor(file, types, true)).toBe(true);
    expect(reachesFacialThroughADoor(file, types, false)).toBe(false);
  });

  it('the type-only reader tells `import type` from a value import', () => {
    const scratch = fs.mkdtempSync(
      path.join(require('os').tmpdir(), 'boundaries-'),
    );
    const file = path.join(scratch, 'x.ts');
    fs.writeFileSync(
      file,
      "import type { A } from './a';\nimport { B } from './b';\nimport type { C, D } from './c';\nexport type { E } from './e';\n",
    );
    try {
      expect([...typeOnlySpecifiersOf(file)].sort()).toEqual([
        './a',
        './c',
        './e',
      ]);
    } finally {
      fs.rmSync(scratch, { recursive: true });
    }
  });

  it('nothing outside src/facial imports the attendance backend config', () => {
    const outside = [
      ...fs
        .readdirSync(SRC, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && entry.name !== 'facial')
        .flatMap(entry => sourceFiles(path.join(SRC, entry.name))),
      ...fs
        .readdirSync(path.join(root, '__tests__'), { withFileTypes: true })
        .filter(entry => entry.isDirectory() && entry.name !== 'facial')
        .flatMap(entry =>
          sourceFiles(path.join(root, '__tests__', entry.name)),
        ),
      path.join(root, 'App.tsx'),
      path.join(root, 'index.js'),
    ].filter(file => file !== __filename);
    const offenders = outside.flatMap(file =>
      specifiersOf(file)
        .filter(specifier => readsBackendConfig(file, specifier))
        .map(specifier => `${path.relative(root, file)} imports ${specifier}`),
    );
    expect(offenders).toEqual([]);
  });

  it('the backend config rule rejects what it should', () => {
    const file = path.join(SRC, 'onsite', 'net', 'api.ts');
    for (const bad of [
      '../../facial/constants/backend',
      '@/facial/constants/backend',
      'src/facial/constants/backend',
    ]) {
      expect([bad, readsBackendConfig(file, bad)]).toEqual([bad, true]);
    }
    for (const good of [
      '../../facial/constants/theme',
      '../../facial/constants/backend.example',
      './backend',
      'react-native',
    ]) {
      expect([good, readsBackendConfig(file, good)]).toEqual([good, false]);
    }
  });
});
