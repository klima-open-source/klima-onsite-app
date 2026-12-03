/**
 * @jest-environment node
 */
import { normalizeCedula } from '~/features/auth/cedula';
import { EntryFailure } from '../../../src/onsite/auth/entry-failure';
import {
  EMPTY_ENTRY_FORM,
  EntryMode,
  entryProblems,
  EntryStage,
  entryStageOf,
  noticeLine,
  noticeOf,
  profileOf,
} from '../../../src/onsite/account/entry-form';
import type { EntryForm } from '../../../src/onsite/account/entry-form';
import { ENTRY_FAILURE_TEXTS } from '../../../src/onsite/account/texts';
import type { LinkIdentity } from '../../../src/onsite/account/link-identity';
import { isPinFormat } from '~/features/auth/pin';
import { digitsOf } from '../../../src/onsite/account/pin-rules';

const IDENTITY: LinkIdentity = {
  personaId: 7,
  name: 'Juan Pérez',
  cedula: '1.234.567.890',
  markedToday: true,
};
const FIRST: EntryForm = {
  cedula: '',
  key: '48291637',
  pin: '2468',
  pinRepeat: '2468',
  consent: true,
};
const readable = { cedulaEditable: false, consentNeeded: true };

describe('the PIN, as the phone and the server check it (one shared module)', () => {
  it('is 4 to 8 digits', () => {
    for (const ok of ['1357', '13579', '13572468'])
      expect(isPinFormat(ok)).toBe(true);
    for (const bad of ['', '135', '135792468', '12a4', '12 34'])
      expect(isPinFormat(bad)).toBe(false);
  });

  it('a field keeps only digits, and no more than it may', () => {
    expect(digitsOf('12-34 56a78 9', 8)).toBe('12345678');
  });
});

describe('the entry form', () => {
  it('a login asks only the PIN (and the cédula when the profile has none), never judging the PIN beyond being there', () => {
    expect(
      entryProblems(EntryMode.LOGIN, EMPTY_ENTRY_FORM, {
        cedulaEditable: false,
        consentNeeded: false,
      }),
    ).toEqual({
      pin: expect.any(String),
    });
    expect(
      entryProblems(
        EntryMode.LOGIN,
        { ...EMPTY_ENTRY_FORM, pin: '1' },
        { cedulaEditable: false, consentNeeded: false },
      ),
    ).toEqual({});
    expect(
      Object.keys(
        entryProblems(EntryMode.LOGIN, EMPTY_ENTRY_FORM, {
          cedulaEditable: true,
          consentNeeded: false,
        }),
      ).sort(),
    ).toEqual(['cedula', 'pin']);
  });

  it('the first time asks the key, a PIN of the right shape twice, and the authorization', () => {
    expect(entryProblems(EntryMode.FIRST_TIME, FIRST, readable)).toEqual({});
    expect(
      Object.keys(
        entryProblems(EntryMode.FIRST_TIME, EMPTY_ENTRY_FORM, readable),
      ).sort(),
    ).toEqual(['consent', 'key', 'pin']);
    expect(
      entryProblems(
        EntryMode.FIRST_TIME,
        { ...FIRST, pin: '12', pinRepeat: '12' },
        readable,
      ).pin,
    ).toBeDefined();
    expect(
      entryProblems(
        EntryMode.FIRST_TIME,
        { ...FIRST, pinRepeat: '2469' },
        readable,
      ).pinRepeat,
    ).toBeDefined();
    expect(
      entryProblems(
        EntryMode.FIRST_TIME,
        { ...FIRST, consent: false },
        readable,
      ).consent,
    ).toBeDefined();
  });

  it('the temporary key is eight digits, typed with or without the group, and anything else is said before asking', () => {
    for (const key of ['48291637', '4829 1637']) {
      expect(
        entryProblems(EntryMode.FIRST_TIME, { ...FIRST, key }, readable).key,
      ).toBeUndefined();
    }
    for (const key of ['4829163', '482916370', 'K7M2QX9A']) {
      expect(
        entryProblems(EntryMode.FIRST_TIME, { ...FIRST, key }, readable).key,
      ).toBe('La clave temporal son 8 números.');
    }
  });

  it('a cédula typed is judged by the shared normalizeCedula', () => {
    const editable = { cedulaEditable: true, consentNeeded: true };
    expect(
      entryProblems(
        EntryMode.FIRST_TIME,
        { ...FIRST, cedula: 'E1234567' },
        editable,
      ).cedula,
    ).toBeDefined();
    expect(normalizeCedula('1098765432')).not.toBeNull();
    expect(
      entryProblems(
        EntryMode.FIRST_TIME,
        { ...FIRST, cedula: '1098765432' },
        editable,
      ).cedula,
    ).toBeUndefined();
  });

  it('a profile for the screen holds the last four digits, never the cédula; an unreadable one says so', () => {
    const profile = profileOf(IDENTITY);
    expect(profile).toEqual({
      personaId: 7,
      name: 'Juan Pérez',
      cedulaLast4: '7890',
      markedToday: true,
    });
    expect(JSON.stringify(profile)).not.toContain('1234567890');
    expect(
      profileOf({ ...IDENTITY, cedula: 'E1234567' }).cedulaLast4,
    ).toBeNull();
  });
});

describe('what the entry screens show first', () => {
  const ready = profileOf(IDENTITY);
  const stage = (state: Partial<Parameters<typeof entryStageOf>[0]>) =>
    entryStageOf({
      consentNeeded: false,
      consentReady: true,
      profile: ready,
      ...state,
    });

  it('goes from reading to the form only with a profile marked today', () => {
    expect(stage({ profile: undefined })).toBe(EntryStage.READING);
    expect(stage({ profile: null })).toBe(EntryStage.NO_PROFILE);
    expect(stage({ profile: { ...ready, markedToday: false } })).toBe(
      EntryStage.NEEDS_MARK,
    );
    expect(stage({})).toBe(EntryStage.FORM);
  });

  it('an authorization that is needed and not finished offers nothing to accept; a login that needs none is not held by it', () => {
    expect(stage({ consentNeeded: true, consentReady: false })).toBe(
      EntryStage.UNAVAILABLE,
    );
    expect(stage({ consentNeeded: false, consentReady: false })).toBe(
      EntryStage.FORM,
    );
    expect(stage({ consentNeeded: true, consentReady: true })).toBe(
      EntryStage.FORM,
    );
  });
});

describe('what a failed attempt says', () => {
  const line = (
    mode: EntryMode,
    failure: EntryFailure,
    seconds: number | null = null,
  ) => noticeLine(mode, noticeOf({ failure, retryAfterSeconds: seconds }));

  it('wrong credentials are one sentence that names no part and no count, one for each screen', () => {
    for (const mode of [EntryMode.LOGIN, EntryMode.FIRST_TIME]) {
      expect(line(mode, EntryFailure.CREDENTIALS)).not.toMatch(/\d/);
      expect(line(mode, EntryFailure.CREDENTIALS)).toContain('o ');
    }
    expect(line(EntryMode.LOGIN, EntryFailure.CREDENTIALS)).toContain('PIN');
    expect(line(EntryMode.FIRST_TIME, EntryFailure.CREDENTIALS)).toContain(
      'clave',
    );
  });

  it('a lockout says the minutes, in hours past two', () => {
    expect(line(EntryMode.LOGIN, EntryFailure.LOCKED, 900)).toBe(
      'Este teléfono se bloqueó un rato por demasiados intentos. Intenta de nuevo en 15 min.',
    );
    expect(line(EntryMode.LOGIN, EntryFailure.LOCKED, 3 * 3600)).toBe(
      'Este teléfono se bloqueó un rato por demasiados intentos. Intenta de nuevo en 3 h.',
    );
  });

  it('a lockout is the phone’s wait: it never says the person is blocked, and has no «restablezcan» hint', () => {
    const text = line(EntryMode.LOGIN, EntryFailure.LOCKED, 900);
    expect(text).toContain('teléfono');
    expect(text.toLowerCase()).not.toContain('tu acceso');
    expect(ENTRY_FAILURE_TEXTS.lockedHint).not.toContain('restablezca');
    expect(ENTRY_FAILURE_TEXTS.lockedHint).toContain('solo este teléfono');
  });

  it('a closed credential says to ask to restore the access, with no minutes in it', () => {
    const text = line(EntryMode.LOGIN, EntryFailure.RESET_REQUIRED);
    expect(text).toBe(
      'Acceso bloqueado. Pídele a tu residente o a la oficina que restablezca tu acceso.',
    );
    expect(text).not.toMatch(/\d|min/);
  });

  it('three wordings: no interface, never answered with an interface, and a server that answered 5xx', () => {
    expect(line(EntryMode.LOGIN, EntryFailure.OFFLINE)).toMatch(/^Sin señal\./);
    expect(line(EntryMode.LOGIN, EntryFailure.UNREACHABLE)).toBe(
      'No pudimos conectar. Puede ser la señal o el servicio. Intenta de nuevo.',
    );
    expect(line(EntryMode.LOGIN, EntryFailure.SERVER_DOWN)).toBe(
      'El servicio no responde. Intenta en unos minutos.',
    );
  });

  it('a lost activation answer guides: «si ya elegiste tu PIN, entra con él»', () => {
    expect(line(EntryMode.FIRST_TIME, EntryFailure.CREDENTIALS)).toContain(
      'Si ya elegiste tu PIN, entra con él',
    );
    expect(line(EntryMode.LOGIN, EntryFailure.CREDENTIALS)).toContain(
      'perfil de asistencia',
    );
  });

  it('every failure has its words', () => {
    for (const failure of Object.values(EntryFailure)) {
      expect(line(EntryMode.LOGIN, failure, 60).length).toBeGreaterThan(10);
    }
  });
});
