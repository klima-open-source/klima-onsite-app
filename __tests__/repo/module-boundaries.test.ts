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

/** What `src/ui` may import (amendments §2.2): React, React Native, vector icons, safe area, the design system's tokens, itself. */
function isAllowedForUi(file: string, specifier: string): boolean {
  if (specifier.startsWith('.')) {
    const target = path.resolve(path.dirname(file), specifier);
    return target.startsWith(path.join(root, 'src', 'ui') + path.sep);
  }
  return (
    specifier === 'react' ||
    specifier === 'react-native' ||
    specifier.startsWith('react-native-vector-icons/') ||
    specifier === 'react-native-safe-area-context' ||
    specifier === '@klima-ds/tokens'
  );
}

describe('module boundaries', () => {
  it('src/ui imports only react, react-native, vector icons, safe area, the design-system tokens and itself', () => {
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
/** The attendance's pictures (logo, icons) may be drawn by the Klima screens: only images, never code. */
const FACIAL_ASSETS = path.join(FACIAL, 'assets');

/**
 * The one file outside `src/facial` that may read the attendance profile's cédula, and the only two services it
 * may import for it (`docs/klima-onsite/2026-12-03-acceso-por-cedula.md` §C.3). Read-only; nothing broader.
 */
const IDENTITY_DOOR_FILE = path.join(SRC, 'shell', 'attendance-identity.ts');
const IDENTITY_SERVICES = [
  path.join(FACIAL, 'services', 'DatabaseService'),
  path.join(FACIAL, 'services', 'SessionService'),
];

function reachesFacialThroughADoor(
  file: string,
  specifier: string,
  typeOnly: boolean,
): boolean {
  const target = targetOf(file, specifier);
  if (target === null || !inside(target, FACIAL)) return true;
  if (FACIAL_DOORS.includes(target)) return true;
  if (file === IDENTITY_DOOR_FILE && IDENTITY_SERVICES.includes(target)) {
    return true;
  }
  if (inside(target, FACIAL_ASSETS) && /\.png$/.test(specifier)) return true;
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
      path.join(root, 'App.tsx'),
      path.join(root, 'index.js'),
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
      '../facial/assets/model.onnx',
      '../facial/assets/../services/SessionService',
    ]) {
      expect([bad, reachesFacialThroughADoor(file, bad, false)]).toEqual([
        bad,
        false,
      ]);
    }
    for (const good of [
      '../facial/assets/sole_logo.png',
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

  it('exactly one file, src/shell/attendance-identity.ts, may import the attendance database and session services, and nothing else of the module', () => {
    for (const service of [
      '../facial/services/DatabaseService',
      '../facial/services/SessionService',
    ]) {
      expect([
        service,
        reachesFacialThroughADoor(IDENTITY_DOOR_FILE, service, false),
      ]).toEqual([service, true]);
      // Any other file, in the same folder or not, is still refused.
      for (const other of ['RootNavigator.tsx', 'entry.ts']) {
        expect([
          other,
          service,
          reachesFacialThroughADoor(
            path.join(SRC, 'shell', other),
            service,
            false,
          ),
        ]).toEqual([other, service, false]);
      }
      expect(
        reachesFacialThroughADoor(
          path.join(SRC, 'onsite', 'account', 'use-claim.ts'),
          '../../facial/services/' + path.basename(service),
          false,
        ),
      ).toBe(false);
    }
    // Even that file reaches no other part of the module: not the backend, the models, the screens or the config.
    for (const bad of [
      '../facial/services/BackendService',
      '../facial/services/MLService',
      '../facial/services/LocationService',
      '../facial/services/DemoService',
      '../facial/screens/home/DashboardScreen',
      '../facial/constants/app',
    ]) {
      expect([
        bad,
        reachesFacialThroughADoor(IDENTITY_DOOR_FILE, bad, false),
      ]).toEqual([bad, false]);
    }
  });

  it('the identity door exports one function, and only the navigator imports it', () => {
    const surface = exportSurface(fs.readFileSync(IDENTITY_DOOR_FILE, 'utf8'));
    expect(surface.values).toEqual(['readLinkIdentity']);
    expect(surface.reexports).toBe(false);
    const doorWithoutExtension = IDENTITY_DOOR_FILE.replace(/\.ts$/, '');
    const importers = [
      ...sourceFiles(SRC),
      path.join(root, 'App.tsx'),
      path.join(root, 'index.js'),
    ].filter(file =>
      specifiersOf(file).some(
        specifier => targetOf(file, specifier) === doorWithoutExtension,
      ),
    );
    // Only the navigator, which hands it to the screens: they never import the attendance module themselves.
    expect(
      importers
        .map(file => path.relative(root, file))
        .filter(
          file => file !== path.join('src', 'shell', 'RootNavigator.tsx'),
        ),
    ).toEqual([]);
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

/** `require(x)` or `import(x)` whose argument is not a plain string literal: no scanner can say where it points. */
function hasDynamicImport(source: string): boolean {
  return /(?<![\w.])(?:require|import)\s*\(\s*(?!['"][^'"`$]*['"]\s*\))/.test(
    source,
  );
}

const DOOR_FILES: Array<{
  file: string;
  exports: string[];
  typesOnly?: boolean;
}> = [
  {
    file: path.join(FACIAL, 'bridge.ts'),
    exports: [
      'ATTENDANCE_BRIDGE_TIMEOUT_MS',
      'AttendanceBridge',
      'AttendanceProfile',
      'AttendanceSendResult',
      'AttendanceSnapshot',
      'createAttendanceBridge',
    ],
  },
  {
    file: path.join(FACIAL, 'FacialGate.tsx'),
    exports: ['FacialGateProps', 'default'],
  },
  {
    file: path.join(FACIAL, 'navigation', 'FacialNavigator.tsx'),
    exports: ['default'],
  },
  {
    file: path.join(FACIAL, 'navigation', 'types.ts'),
    exports: [
      'AppScreenProps',
      'AppStackParams',
      'AuthScreenProps',
      'AuthStackParams',
      'CheckInFlowParams',
      'RootScreenProps',
      'RootStackParams',
    ],
    typesOnly: true,
  },
];

/** What a file exports, and whether it re-exports anything from elsewhere (which a door must never do). */
function exportSurface(source: string): {
  names: string[];
  reexports: boolean;
  values: string[];
} {
  const names: string[] = [];
  const values: string[] = [];
  for (const match of source.matchAll(
    /^export\s+(default\s+)?(?:(type|interface)\s+|(?:async\s+)?(function|const|class|enum)\s+)(\w+)/gm,
  )) {
    const name = match[1] ? 'default' : match[4];
    names.push(name);
    if (!match[2]) values.push(name);
  }
  for (const match of source.matchAll(
    /^export\s+default\s+(?!function|class|async)(\w+)/gm,
  )) {
    names.push('default');
    values.push(match[1]);
  }
  const reexports = /^export\s+(?:type\s+)?(?:\*|\{)/m.test(source);
  return { names: [...new Set(names)].sort(), reexports, values };
}

describe('module boundaries: the doors and dynamic imports', () => {
  it('the doors into the attendance module export exactly what they are meant to, and re-export nothing', () => {
    for (const door of DOOR_FILES) {
      const surface = exportSurface(fs.readFileSync(door.file, 'utf8'));
      expect([path.relative(root, door.file), surface.names]).toEqual([
        path.relative(root, door.file),
        [...door.exports].sort(),
      ]);
      expect([path.relative(root, door.file), surface.reexports]).toEqual([
        path.relative(root, door.file),
        false,
      ]);
      if (door.typesOnly) expect(surface.values).toEqual([]);
    }
  });

  it('the export check rejects a door that re-exports a service or adds a value', () => {
    expect(
      exportSurface("export * from './services/MLService';\n").reexports,
    ).toBe(true);
    expect(
      exportSurface("export { mlService } from './services/MLService';\n")
        .reexports,
    ).toBe(true);
    expect(
      exportSurface("export type { Persona } from '../types';\n").reexports,
    ).toBe(true);
    expect(
      exportSurface('export const secret = 1;\nexport function f() {}\n').names,
    ).toEqual(['f', 'secret']);
    expect(exportSurface('export const secret = 1;\n').values).toEqual([
      'secret',
    ]);
    expect(
      exportSurface('export type A = 1;\nexport interface B {}\n').values,
    ).toEqual([]);
  });

  it('no file scans as clean while hiding an import behind a template literal or an expression', () => {
    const files = [
      ...sourceFiles(SRC),
      path.join(root, 'App.tsx'),
      path.join(root, 'index.js'),
    ];
    const offenders = files.filter(file =>
      hasDynamicImport(fs.readFileSync(file, 'utf8')),
    );
    expect(offenders.map(file => path.relative(root, file))).toEqual([]);
  });

  it('the dynamic import check rejects what it should', () => {
    for (const bad of [
      'const x = require(`../facial/services/${name}`);',
      'const x = require(path);',
      "const x = require('../facial/' + 'services/DatabaseService');",
      "await import(base + '/x');",
      'import(`./${x}`)',
    ]) {
      expect([bad, hasDynamicImport(bad)]).toEqual([bad, true]);
    }
    for (const good of [
      "const x = require('./a');",
      "await import('./a');",
      "import React from 'react';",
      'function important(x) { return x; }',
      "jest.requireActual('./a')",
    ]) {
      expect([good, hasDynamicImport(good)]).toEqual([good, false]);
    }
  });

  it('the doors rule covers App.tsx and index.js: a violation in either is caught', () => {
    for (const entry of ['App.tsx', 'index.js']) {
      const file = path.join(root, entry);
      expect(
        reachesFacialThroughADoor(
          file,
          './src/facial/services/DatabaseService',
          false,
        ),
      ).toBe(false);
      expect(
        reachesFacialThroughADoor(file, './src/facial/FacialGate', false),
      ).toBe(true);
    }
  });
});

describe('module boundaries: the web opens outside the app', () => {
  it("nothing imports a WebView: the server's cookies would win over the bearer token", () => {
    const files = [
      ...sourceFiles(SRC),
      path.join(root, 'App.tsx'),
      path.join(root, 'index.js'),
    ];
    const offenders = files.filter(file =>
      specifiersOf(file).some(specifier => /webview/i.test(specifier)),
    );
    expect(offenders.map(file => path.relative(root, file))).toEqual([]);
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    );
    expect(
      Object.keys(pkg.dependencies).filter(name => /webview/i.test(name)),
    ).toEqual([]);
  });
});
