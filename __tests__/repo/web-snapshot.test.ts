import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..', '..');
const web = path.join(root, 'web');

const FORBIDDEN_NAMES = new Set([
  '.superpowers',
  '.agents',
  '.claude',
  '.mcp.json',
  'skills-lock.json',
]);

/** What git tracks under web/: the snapshot, not whatever the working tree holds. */
function trackedFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '-z', 'web'], {
    cwd: root,
    encoding: 'utf8',
  });
  return out.split('\0').filter(Boolean);
}

describe('web snapshot', () => {
  it('records the source commit', () => {
    const recorded = fs.readFileSync(path.join(web, '.klima-snapshot'), 'utf8');
    expect(recorded).toMatch(/^[0-9a-f]{40} corte-servidor\n$/);
  });

  it('the sync refuses when web/ has its own commits', () => {
    const script = path.join(root, 'scripts', 'sync-web-snapshot.sh');
    const before = fs.readFileSync(path.join(web, '.klima-snapshot'), 'utf8');
    let status = 0;
    let stderr = '';
    try {
      execFileSync('bash', [script, root, 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (error) {
      const failure = error as { status: number; stderr: string };
      status = failure.status;
      stderr = failure.stderr;
    }
    expect(status).not.toBe(0);
    expect(stderr).toContain('bloqueado');
    expect(fs.readFileSync(path.join(web, '.klima-snapshot'), 'utf8')).toBe(
      before,
    );
  });

  it('brings no secrets, staff data nor agent tooling', () => {
    const offenders = trackedFiles().filter(file => {
      const parts = file.split('/');
      const name = parts[parts.length - 1];
      const isEnv =
        name === '.env' ||
        (name.startsWith('.env.') && name !== '.env.example');
      return (
        isEnv ||
        name.endsWith('.xlsx') ||
        parts.some(part => FORBIDDEN_NAMES.has(part))
      );
    });
    expect(offenders).toEqual([]);
  });

  it('is the Klima Onsite app', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(web, 'package.json'), 'utf8'),
    );
    expect(pkg.name).toBe('klima-onsite');
    expect(pkg.scripts).toEqual(
      expect.objectContaining({
        build: expect.any(String),
        test: expect.any(String),
        typecheck: expect.any(String),
      }),
    );
  });

  it('keeps the binding product docs', () => {
    for (const p of [
      'docs/superpowers/specs/2026-11-30-rediseno-simple-design.md',
      'docs/ARCHITECTURE.md',
      'supabase/migrations',
    ]) {
      expect(fs.existsSync(path.join(web, p))).toBe(true);
    }
  });
});
