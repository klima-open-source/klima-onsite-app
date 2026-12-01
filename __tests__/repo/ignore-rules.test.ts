import { spawnSync } from 'child_process';
import path from 'path';

const root = path.resolve(__dirname, '..', '..');

function isIgnored(file: string): boolean {
  const result = spawnSync('git', ['check-ignore', '-q', file], { cwd: root });
  return result.status === 0;
}

describe('ignore rules', () => {
  it("the agents' handoff folder is ignored only at the root", () => {
    expect(isIgnored('docs/superpowers/x.md')).toBe(true);
    expect(isIgnored('web/docs/superpowers/x.md')).toBe(false);
  });

  it('web env files are ignored except the example', () => {
    expect(isIgnored('web/.env')).toBe(true);
    expect(isIgnored('web/.env.example')).toBe(false);
    expect(isIgnored('web/CLAUDE.md')).toBe(false);
  });

  it('web build outputs are ignored', () => {
    expect(isIgnored('web/node_modules/a')).toBe(true);
    expect(isIgnored('web/.nuxt/a')).toBe(true);
    expect(isIgnored('web/.output/a')).toBe(true);
  });

  it('the attendance backend config stays ignored', () => {
    expect(isIgnored('src/constants/backend.ts')).toBe(true);
  });
});
