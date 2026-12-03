import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..', '..');

describe('dependency parity', () => {
  it('zod and ofetch match the versions the web runs', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    );
    const lock = fs.readFileSync(path.join(root, 'web', 'bun.lock'), 'utf8');
    const zod = pkg.dependencies.zod;
    const ofetch = pkg.dependencies.ofetch;
    expect(lock).toContain(`"zod": ["zod@${zod}"`);
    expect(lock).toContain(`"ofetch": ["ofetch@${ofetch}"`);
  });
});
