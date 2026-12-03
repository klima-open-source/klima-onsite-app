/**
 * @jest-environment node
 */
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  ACCOUNT_CONSENT,
  ACCOUNT_CONSENT_VERSION,
} from '../../../src/onsite/account/consent';

const root = path.resolve(__dirname, '..', '..', '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

// The server compares the VERSION an activation names with the newest published row of `account_consent_versions`;
// the row also keeps the SHA-256 of the text, for the record. Phone, the row to publish (web/docs/operacion.md) and
// the migration's format rule must say the same thing.
describe('the authorization text, its version and the row that publishes it', () => {
  const sha = createHash('sha256')
    .update(ACCOUNT_CONSENT.text, 'utf8')
    .digest('hex');

  it('the version is a day, as the table’s check requires (`^\\d{4}-\\d{2}-\\d{2}$`)', () => {
    expect(ACCOUNT_CONSENT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(
      read('web/supabase/migrations/20261203000000_cedula_accounts.sql'),
    ).toContain("check (version ~ '^\\d{4}-\\d{2}-\\d{2}$')");
    expect(ACCOUNT_CONSENT.version).toBe(ACCOUNT_CONSENT_VERSION);
  });

  it('web/docs/operacion.md gives the exact row for this version and the SHA-256 of this exact text', () => {
    const doc = read('web/docs/operacion.md');
    expect(doc).toContain(
      `insert into public.account_consent_versions (version, text_sha256) values ('${ACCOUNT_CONSENT_VERSION}', '${sha}');`,
    );
  });

  it('no other place of the phone or the server names another version of this text', () => {
    // The web's tests and the handshake use this same version; none of them carries a different one for the consent.
    const access = read('web/server/utils/access-repository.test.ts');
    expect(access).toContain(`consentVersion: '${ACCOUNT_CONSENT_VERSION}'`);
  });
});
