/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..', '..');
const FOLDERS = ['src/ui', 'src/onsite', 'src/shell'];
/** The token module is the one place colours are read; it reads them from `@klima-ds/tokens`, so it types none either. */
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(/;

/**
 * Colours the design system does not have, typed by hand on purpose. Each one
 * is a request to the design team (listed in the design-system report).
 */
const ALLOWLIST: Record<string, readonly string[]> = {
  // Android's own status bar over the frozen attendance (AppCompat's
  // `material_grey_600`, and black by night): it must match the system, and the
  // design system has neither a mid grey nor a pure black.
  'src/shell/RootNavigator.tsx': ['#757575', '#000000'],
};

function sources(dir: string): string[] {
  return fs
    .readdirSync(path.join(root, dir), { withFileTypes: true })
    .flatMap(entry => {
      const relative = path.join(dir, entry.name);
      if (entry.isDirectory()) return sources(relative);
      return /\.tsx?$/.test(entry.name) ? [relative] : [];
    });
}

describe('colours come from the design system', () => {
  const TOKEN_MODULE = 'src/ui/tokens.ts';
  const files = FOLDERS.flatMap(sources).filter(file => file !== TOKEN_MODULE);

  it('no hex or rgb literal in src/ui, src/onsite or src/shell, but the commented allowlist', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const allowed = ALLOWLIST[file] ?? [];
      const text = fs.readFileSync(path.join(root, file), 'utf8');
      for (const [number, line] of text.split('\n').entries()) {
        if (!COLOR_LITERAL.test(line)) continue;
        if (allowed.some(literal => line.includes(literal))) continue;
        offenders.push(`${file}:${number + 1}: ${line.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the allowlist has no stale entries', () => {
    for (const [file, literals] of Object.entries(ALLOWLIST)) {
      const text = fs.readFileSync(path.join(root, file), 'utf8');
      for (const literal of literals)
        expect([file, text]).toEqual([file, expect.stringContaining(literal)]);
    }
  });

  it('the token module reads colours from @klima-ds/tokens and types no hex', () => {
    const text = fs.readFileSync(path.join(root, TOKEN_MODULE), 'utf8');
    expect(text).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?![^`]*`)/);
    expect(text).toContain("from '@klima-ds/tokens'");
  });

  it('@klima-ds/tokens is pinned exactly', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    );
    expect(pkg.dependencies['@klima-ds/tokens']).toBe('0.1.0');
  });
});
