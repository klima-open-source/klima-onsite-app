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
    ...source.matchAll(/(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g),
  ].map(match => match[1]);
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
