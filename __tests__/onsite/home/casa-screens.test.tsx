/**
 * @jest-environment node
 */
import React from 'react';
import { act } from 'react-test-renderer';
import { ReportMoment, ReportType } from '~/features/reports/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import { AvisosScreen } from '../../../src/onsite/home/AvisosScreen';
import { GuideScreen } from '../../../src/onsite/home/GuideScreen';
import type { KlimaActions } from '../../../src/onsite/home/KlimaCasa';
import { MyAccountScreen } from '../../../src/onsite/home/MyAccountScreen';
import { MyRecordScreen } from '../../../src/onsite/home/MyRecordScreen';
import { WhatWeRecordScreen } from '../../../src/onsite/home/WhatWeRecordScreen';
import { MenuEntry } from '../../../src/onsite/menu/menu';
import { OutboxProblemKind } from '../../../src/onsite/outbox/outbox-controller';
import type { OutboxSnapshot } from '../../../src/onsite/outbox/outbox-controller';
import { NATIVE_APP_VERSION } from '../../../src/onsite/version';
import {
  buttonLabels,
  flush,
  hasButton,
  press,
  render,
  textsOf as allTexts,
} from '../../../test-support/screen';

/** Feather draws each icon as one glyph of the private use area: not a word on screen. */
const ICON_GLYPH = /^[\uE000-\uF8FF]+$/;

/** The words on screen, without the icons. */
function textsOf(renderer: ReturnType<typeof render>): string[] {
  return allTexts(renderer).filter(text => !ICON_GLYPH.test(text));
}

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));
// «Mi cuenta» reads the kind of the session (a PIN to change only for the phone's own account) and its api.
const mockSession: { state: unknown; api: unknown } = {
  state: { status: 'signed_in', profile: null },
  api: { request: jest.fn() },
};
jest.mock('../../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => mockSession,
}));

const QUIET: OutboxSnapshot = {
  pendingMine: 0,
  sendingNow: false,
  lastError: null,
  othersWaiting: 0,
  countsKnown: true,
};
let mockSnapshot: OutboxSnapshot = QUIET;
const mockSendNow = jest.fn();
jest.mock('../../../src/onsite/outbox/useOutbox', () => ({
  useOutbox: () => ({
    snapshot: mockSnapshot,
    sendNow: mockSendNow,
    afterCapture: jest.fn(),
  }),
}));

const USER: User = {
  id: 'u1',
  email: 'ana@example.com',
  name: 'Ana',
  role: UserRole.RESIDENT,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

function actions(): jest.Mocked<KlimaActions> {
  return {
    openAttendance: jest.fn(),
    signIn: jest.fn(),
    signOut: jest.fn().mockResolvedValue(undefined),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSnapshot = QUIET;
  mockSendNow.mockResolvedValue(undefined);
});

describe('«Qué contar»', () => {
  it('shows the five points, numbered, with the shared titles and the words of the moment, and goes back', () => {
    const onBack = jest.fn();
    const renderer = render(
      <GuideScreen
        moment={ReportMoment.MIDDAY}
        type={ReportType.SITE}
        onBack={onBack}
      />,
    );
    expect(textsOf(renderer)).toEqual([
      'Qué contar',
      'Reporte del mediodía',
      '1 · Qué se logró',
      'Qué lograron en la mañana',
      'Con cantidades: hincas, mesas, módulos, metros.',
      '2 · Qué sigue',
      'Qué harán en la tarde',
      'Frentes, cuadrillas y cuánto esperan avanzar.',
      '3 · Personal',
      'Si sigue toda la gente',
      'Quién llegó tarde o se fue.',
      '4 · Materiales y equipos',
      'Qué material llegó y qué falta',
      'Si llegó algo, la remisión en una foto.',
      '5 · Qué los frena',
      'Qué los frena y si hubo accidentes',
      'Lluvia, permisos, comunidad, daños; también casi accidentes.',
    ]);
    press(renderer, 'Volver');
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('in the closing report, «Qué sigue» is tomorrow', () => {
    const renderer = render(
      <GuideScreen
        moment={ReportMoment.AFTERNOON}
        type={ReportType.SITE}
        onBack={jest.fn()}
      />,
    );
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining(['2 · Qué sigue', 'Qué harán mañana']),
    );
    expect(textsOf(renderer)).not.toContain('Qué harán en la tarde');
  });

  it('an SST home shows the five safety points, numbered, in the shared words of the moment', () => {
    const renderer = render(
      <GuideScreen
        moment={ReportMoment.MORNING}
        type={ReportType.SAFETY}
        onBack={jest.fn()}
      />,
    );
    expect(textsOf(renderer)).toEqual([
      'Qué contar',
      'Reporte de seguridad de la mañana',
      '1 · Charla',
      'La charla de hoy',
      'Si se dio, el tema y cuántos asistieron.',
      '2 · Protección y permisos',
      'Personal, protección y permisos',
      'Si todos tienen sus elementos y los permisos de trabajo al día: alturas, eléctrico, excavación.',
      '3 · Riesgos',
      'Riesgos que viste',
      'Condiciones o actos inseguros, y dónde.',
      '4 · Incidentes',
      'Incidentes o casi accidentes',
      'Qué pasó y a quién, o que no hubo.',
      '5 · Pendientes',
      'Qué falta corregir y quién',
      'Quién lo corrige y para cuándo.',
    ]);
  });

  it('the store’s guide shows its four points', () => {
    const renderer = render(
      <GuideScreen
        moment={ReportMoment.MIDDAY}
        type={ReportType.STORE}
        onBack={jest.fn()}
      />,
    );
    expect(textsOf(renderer).slice(0, 3)).toEqual([
      'Qué contar',
      'Reporte del almacén',
      '1 · Movimientos',
    ]);
    expect(textsOf(renderer).filter(text => /^\d · /.test(text))).toEqual([
      '1 · Movimientos',
      '2 · Por agotarse',
      '3 · Lo que llega',
      '4 · Novedades',
    ]);
  });
});

describe('«Avisos»', () => {
  it('with nothing waiting: «Todo enviado», and no office messages', () => {
    const renderer = render(<AvisosScreen onBack={jest.fn()} />);
    expect(textsOf(renderer)).toEqual(['Avisos', 'Todo enviado']);
    expect(buttonLabels(renderer)).toEqual(['Volver']);
  });

  it('lists what the outbox holds, most urgent first, and offers to send now', () => {
    mockSnapshot = {
      pendingMine: 2,
      sendingNow: false,
      lastError: {
        kind: OutboxProblemKind.NEEDS_ATTENTION,
        message: 'No tienes acceso a esta obra.',
      },
      othersWaiting: 1,
      countsKnown: true,
    };
    const renderer = render(<AvisosScreen onBack={jest.fn()} />);
    expect(textsOf(renderer)).toEqual([
      'Avisos',
      'Un reporte no se pudo enviar.',
      'No tienes acceso a esta obra.',
      'Por enviar',
      '2 reportes guardados. Salen solos cuando haya señal.',
      'De otra cuenta',
      '1 reporte de otra persona espera en este teléfono. Sale cuando ella entre.',
      'ENVIAR AHORA',
    ]);
    press(renderer, 'ENVIAR AHORA');
    expect(mockSendNow).toHaveBeenCalledTimes(1);
  });

  it('before the counts were read it claims nothing: no «Todo enviado»', () => {
    mockSnapshot = { ...QUIET, countsKnown: false };
    const renderer = render(<AvisosScreen onBack={jest.fn()} />);
    expect(textsOf(renderer)).toEqual([
      'Avisos',
      'Mirando lo guardado en este teléfono…',
    ]);
  });

  it('while sending says so, and does not offer to send again', () => {
    mockSnapshot = { ...QUIET, pendingMine: 1, sendingNow: true };
    const renderer = render(<AvisosScreen onBack={jest.fn()} />);
    expect(textsOf(renderer)).toContain('Enviando…');
    expect(hasButton(renderer, 'ENVIAR AHORA')).toBe(false);
  });
});

describe('«Qué registra la app»', () => {
  it('is the approved copy, exactly, and nothing else', () => {
    const renderer = render(<WhatWeRecordScreen onBack={jest.fn()} />);
    expect(textsOf(renderer)).toEqual([
      'Qué registra la app',
      'Sin letra menuda',
      'Sí registra',
      'Tu entrada y tu salida',
      'Los reportes que envías',
      'Cuándo entras o sales de una minigranja de la empresa',
      'No registra',
      'Dónde estás fuera de las minigranjas',
      'Tus recorridos',
      'Tus fotos, contactos o mensajes',
      'Tu rostro: no sale del teléfono',
      'Para qué',
      'Para recordarte marcar, contar bien tus horas y por la seguridad de las instalaciones.',
    ]);
  });
});

describe('«Mi registro»', () => {
  it('lists only the rows that exist today, with no numbers', () => {
    const onOpenWhatWeRecord = jest.fn();
    const onOpenAccount = jest.fn();
    const renderer = render(
      <MyRecordScreen
        record={null}
        onTime={null}
        onBack={jest.fn()}
        onOpenWhatWeRecord={onOpenWhatWeRecord}
        onOpenAccount={onOpenAccount}
      />,
    );
    expect(buttonLabels(renderer)).toEqual([
      'Volver',
      'Qué registra la app',
      'Mi cuenta',
    ]);
    expect(textsOf(renderer).join(' ')).not.toMatch(/\d/);
    expect(textsOf(renderer)).not.toContain('Lo aprueba tu líder.');
    press(renderer, 'Qué registra la app');
    press(renderer, 'Mi cuenta');
    expect(onOpenWhatWeRecord).toHaveBeenCalledTimes(1);
    expect(onOpenAccount).toHaveBeenCalledTimes(1);
  });

  it('with the month’s number, the same line as the home’s card, then where it comes from and who approves it (M-R1-3)', () => {
    const renderer = render(
      <MyRecordScreen
        record="Tiempo extra estimado de Ana en diciembre: 2 h 30 min."
        onTime={null}
        onBack={jest.fn()}
        onOpenWhatWeRecord={jest.fn()}
        onOpenAccount={jest.fn()}
      />,
    );
    expect(textsOf(renderer).slice(1, 4)).toEqual([
      'Tiempo extra estimado de Ana en diciembre: 2 h 30 min.',
      'Con las marcas de este teléfono.',
      'Lo aprueba tu líder.',
    ]);
  });

  it('with her reports on time, first: the count and how it is counted, then the overtime', () => {
    const renderer = render(
      <MyRecordScreen
        record="Tiempo extra estimado de Ana en diciembre: 2 h 30 min."
        onTime={{
          line: 'Reportes a tiempo en diciembre: 38 de 40.',
          copy: null,
        }}
        onBack={jest.fn()}
        onOpenWhatWeRecord={jest.fn()}
        onOpenAccount={jest.fn()}
      />,
    );
    expect(textsOf(renderer).slice(1, 4)).toEqual([
      'Reportes a tiempo en diciembre: 38 de 40.',
      'Cuenta la hora en que grabaste, aunque se haya enviado después.',
      'Tiempo extra estimado de Ana en diciembre: 2 h 30 min.',
    ]);
  });

  it('without signal, the count kept on the phone says the date of its copy', () => {
    const renderer = render(
      <MyRecordScreen
        record={null}
        onTime={{
          line: 'Reportes a tiempo en diciembre: 38 de 40.',
          copy: 'Copia del 2 de diciembre, 10:20 a. m.',
        }}
        onBack={jest.fn()}
        onOpenWhatWeRecord={jest.fn()}
        onOpenAccount={jest.fn()}
      />,
    );
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Reportes a tiempo en diciembre: 38 de 40.',
        'Copia del 2 de diciembre, 10:20 a. m.',
        'Se actualiza cuando haya señal.',
      ]),
    );
    expect(textsOf(renderer)).not.toContain('Lo aprueba tu líder.');
  });
});

describe('«Mi cuenta»', () => {
  const sessionOf = (email: string) => ({
    status: 'signed_in',
    profile: {
      user: { ...USER, email },
      client: { reportScreen: true, minVersion: null, account: null },
      savedAt: '2026-12-04T00:00:00.000Z',
    },
  });
  beforeEach(() => {
    mockSession.state = sessionOf(USER.email);
  });

  function account(overrides: Partial<KlimaActions> = {}) {
    const given = { ...actions(), ...overrides };
    const renderer = render(
      <MyAccountScreen
        user={USER}
        attendance={{
          profiles: 1,
          ownerPersonaId: 1,
          ownerName: 'Ana',
          waiting: 0,
        }}
        project={{ id: 'p1', code: '0054', name: 'Magangué Occidente' }}
        actions={given}
        onBack={jest.fn()}
      />,
    );
    return { renderer, actions: given };
  }

  it('the office’s email session has no PIN to change; the phone’s own account has «Cambiar mi PIN», which opens its sheet', () => {
    expect(buttonLabels(account().renderer)).not.toContain('Cambiar mi PIN');
    mockSession.state = sessionOf('');
    const { renderer } = account();
    expect(buttonLabels(renderer)).toContain('Cambiar mi PIN');
    press(renderer, 'Cambiar mi PIN');
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'PIN de ahora',
        'PIN nuevo',
        'Repite el PIN nuevo',
      ]),
    );
  });

  it('«Eliminar mi cuenta» is only the phone’s own account’s, last on the screen, and the day replaces it once asked (it is still there after a relaunch)', async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage');
    await AsyncStorage.clear();
    expect(buttonLabels(account().renderer)).not.toContain(
      'Eliminar mi cuenta',
    );

    mockSession.state = {
      ...(sessionOf('') as object),
      profile: {
        ...(sessionOf('') as { profile: object }).profile,
        user: { ...USER, email: '', personId: 'persona-1' },
      },
    };
    (mockSession.api as { request: jest.Mock }).request.mockResolvedValue({
      requestedAt: '2026-12-05T02:30:00.000Z',
    });
    const { renderer } = account();
    const labels = buttonLabels(renderer);
    expect(labels).toContain('Eliminar mi cuenta');
    // At the bottom: after everything else the screen offers.
    expect(
      labels.filter(l => l !== 'Cerrar' && l !== 'No pedirlo').at(-1),
    ).toBe('Eliminar mi cuenta');
    press(renderer, 'Eliminar mi cuenta');
    press(renderer, 'PEDIR QUE ELIMINEN MI CUENTA');
    await flush();
    expect(textsOf(renderer)).toContain(
      'Solicitud enviada el 4 de diciembre de 2026.',
    );
    expect(buttonLabels(renderer)).not.toContain('Eliminar mi cuenta');
    expect(
      (mockSession.api as { request: jest.Mock }).request,
    ).toHaveBeenCalledWith(
      '/api/auth/native/delete-request',
      expect.objectContaining({ method: 'POST' }),
    );

    // Another launch: the day is read back, and the row is not offered again.
    const again = account();
    await flush();
    expect(textsOf(again.renderer)).toContain(
      'Solicitud enviada el 4 de diciembre de 2026.',
    );
    expect(buttonLabels(again.renderer)).not.toContain('Eliminar mi cuenta');
  });

  it('an account that holds nobody (no role, no person) has no «Eliminar mi cuenta»: nothing to erase', () => {
    mockSession.state = {
      ...(sessionOf('') as object),
      profile: {
        ...(sessionOf('') as { profile: object }).profile,
        user: { ...USER, email: '', role: '' },
      },
    };
    expect(buttonLabels(account().renderer)).not.toContain(
      'Eliminar mi cuenta',
    );
  });

  it('says who is signed in, the rows the menu had, and the version', () => {
    const { renderer } = account();
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Mi cuenta',
        'Ana',
        'ana@example.com',
        'Obra',
        '0054 · Magangué Occidente',
        `Klima Onsite ${NATIVE_APP_VERSION} · Una app de Solé`,
      ]),
    );
    expect(buttonLabels(renderer)).toEqual(
      expect.arrayContaining([
        'Mi asistencia. Perfil: Ana',
        'Asistencia de otra persona. Con su cara, en este teléfono',
        'Cerrar sesión. Ana',
      ]),
    );
    expect(hasButton(renderer, 'Diagnóstico')).toBe(false);
  });

  it('the attendance rows open attendance, as the menu did', () => {
    const { renderer, actions: given } = account();
    press(renderer, 'Mi asistencia');
    expect(given.openAttendance).toHaveBeenCalledWith(MenuEntry.MY_ATTENDANCE);
  });

  it('signing out shows its progress and every row waits for it', async () => {
    let finish: () => void = () => undefined;
    const { renderer } = account({
      signOut: jest.fn(
        () =>
          new Promise<void>(resolve => {
            finish = resolve;
          }),
      ),
    });
    press(renderer, 'Cerrar sesión');
    expect(textsOf(renderer)).toContain('Cerrando sesión…');
    // No way back while the session goes, and no row takes a tap.
    expect(hasButton(renderer, 'Volver')).toBe(false);
    for (const label of buttonLabels(renderer)) {
      expect([
        label,
        renderer.root.find(
          node =>
            node.props.accessibilityRole === 'button' &&
            node.props.accessibilityLabel === label &&
            typeof node.props.onPress === 'function',
        ).props.accessibilityState?.disabled,
      ]).toEqual([label, true]);
    }
    await act(async () => {
      finish();
      await Promise.resolve();
    });
  });

  it('in a development build, the diagnostics are a row', () => {
    const openDiagnostics = jest.fn();
    const { renderer } = account({ openDiagnostics });
    press(renderer, 'Diagnóstico');
    expect(openDiagnostics).toHaveBeenCalledTimes(1);
  });
});
