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
    return /\.(ts|tsx|js)$/.test(entry.name) ? [full] : [];
  });
}

describe('react-native-paper', () => {
  it('react-native-paper is neither a dependency nor imported', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    );
    expect({
      ...pkg.dependencies,
      ...pkg.devDependencies,
    }).not.toHaveProperty('react-native-paper');
    const lock = fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8');
    expect(lock).not.toContain('node_modules/react-native-paper');
    const importers = [
      ...sourceFiles(path.join(root, 'src')),
      path.join(root, 'App.tsx'),
      path.join(root, 'index.js'),
      path.join(root, 'jest.config.js'),
      path.join(root, 'metro.config.js'),
    ].filter(file =>
      fs.readFileSync(file, 'utf8').includes('react-native-paper'),
    );
    expect(importers.map(file => path.relative(root, file))).toEqual([]);
  });
});
