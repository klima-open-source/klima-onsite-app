import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..', '..');

function isIgnored(file: string): boolean {
  return (
    spawnSync('git', ['check-ignore', '-q', file], { cwd: root }).status === 0
  );
}

describe('facial move', () => {
  it('src holds no attendance code outside src/facial', () => {
    const moved = [
      'assets',
      'components',
      'constants',
      'hooks',
      'navigation',
      'screens',
      'services',
      'types',
      'utils',
    ];
    for (const dir of moved) {
      expect(fs.existsSync(path.join(root, 'src', dir))).toBe(false);
      expect(fs.existsSync(path.join(root, 'src', 'facial', dir))).toBe(true);
    }
  });

  it('the attendance backend config is ignored at its old and new path', () => {
    expect(isIgnored('src/constants/backend.ts')).toBe(true);
    expect(isIgnored('src/facial/constants/backend.ts')).toBe(true);
  });
});
