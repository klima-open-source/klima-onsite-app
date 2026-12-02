/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import { COPIED_TEXTS } from '../../src/onsite/home/texts';
import { MENU_TEXTS } from '../../src/onsite/menu/texts';
import { OUTBOX_COPIED_TEXTS } from '../../src/onsite/outbox/texts';
import { CAPTURE_COPIED_TEXTS } from '../../src/onsite/report/texts';

const root = path.resolve(__dirname, '..', '..');

/** Every text the app copies from Klima, with the file under `web/` it comes from. Later tasks extend the table. */
const COPIED: ReadonlyArray<{ text: string; file: string }> = [
  {
    text: 'Escribe un correo válido.',
    file: 'web/app/features/auth/schemas.ts',
  },
  { text: 'Escribe tu contraseña.', file: 'web/app/features/auth/schemas.ts' },
  {
    text: COPIED_TEXTS.badCredentials,
    file: 'web/server/api/auth/login.post.ts',
  },
  { text: COPIED_TEXTS.network, file: 'web/app/core/errors.ts' },
  { text: COPIED_TEXTS.appName, file: 'web/app/config/app.ts' },
  {
    text: COPIED_TEXTS.sessionEnded,
    file: 'web/app/features/reports/components/ReportScreen.vue',
  },
  {
    text: MENU_TEXTS.notices,
    file: 'web/app/features/reports/components/FieldMenu.vue',
  },
  {
    text: MENU_TEXTS.ranking,
    file: 'web/app/features/reports/components/FieldMenu.vue',
  },
  {
    text: MENU_TEXTS.board,
    file: 'web/app/features/reports/components/FieldMenu.vue',
  },
  {
    text: MENU_TEXTS.sendNotices,
    file: 'web/app/features/reports/components/FieldMenu.vue',
  },
  {
    text: MENU_TEXTS.signOut,
    file: 'web/app/features/reports/components/FieldMenu.vue',
  },
  {
    text: OUTBOX_COPIED_TEXTS.reviewTimedOut,
    file: 'web/app/features/reports/services/outbox-gateway.ts',
  },
  {
    text: CAPTURE_COPIED_TEXTS.nothingRecorded,
    file: 'web/app/features/reports/report-screen.ts',
  },
  {
    text: CAPTURE_COPIED_TEXTS.audioEmpty,
    file: 'web/app/features/reports/media.ts',
  },
  {
    text: CAPTURE_COPIED_TEXTS.microphoneFailed,
    file: 'web/app/features/reports/report-screen.ts',
  },
  {
    text: CAPTURE_COPIED_TEXTS.photoFailed,
    file: 'web/app/composables/useVoiceReport.ts',
  },
  {
    text: CAPTURE_COPIED_TEXTS.waitForPhoto,
    file: 'web/app/features/reports/report-screen.ts',
  },
  {
    text: CAPTURE_COPIED_TEXTS.photoSaved,
    file: 'web/app/features/reports/components/PhotoButton.vue',
  },
  {
    text: CAPTURE_COPIED_TEXTS.photosSaved,
    file: 'web/app/features/reports/components/PhotoButton.vue',
  },
];

describe('texts parity', () => {
  it.each(COPIED)('«$text» appears verbatim in $file', ({ text, file }) => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    expect(source).toContain(text);
  });

  it('every copied text appears verbatim in its web source', () => {
    const missing = COPIED.filter(
      ({ text, file }) =>
        !fs.readFileSync(path.join(root, file), 'utf8').includes(text),
    );
    expect(missing).toEqual([]);
  });
});
