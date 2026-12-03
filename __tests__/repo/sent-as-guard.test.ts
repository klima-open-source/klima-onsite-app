/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..', '..', 'src');

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === 'facial' ? [] : sources(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

// «As whom» a call goes out is the owner key (`sentAsOf`), never the account's own `user.id`: for a phone's own account
// they differ, and a call sent as the account is refused on the phone before it leaves.
describe('no caller says «as whom» with a raw user id', () => {
  const PASSING = /(sentAs|ownerId|userId)\s*[:=]\s*\{?\s*[\w.?]*\buser\.id\b/;
  const PROVIDER_PROP =
    /(RequestsProvider|OnTimeProvider|ScheduleProvider)[^>]*\buserId=\{[^}]*\.id\b/;
  it.each(sources(root).map(file => [path.relative(root, file), file]))(
    '%s',
    (_name, file) => {
      const text = fs.readFileSync(file, 'utf8');
      const offending = text
        .split('\n')
        .filter(
          line => !line.trim().startsWith('//') && !line.includes('sentAsOf'),
        )
        .filter(line => PASSING.test(line) || PROVIDER_PROP.test(line));
      expect(offending).toEqual([]);
    },
  );
});
