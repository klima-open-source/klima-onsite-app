/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import React from 'react';
import { act } from 'react-test-renderer';
import { GalleryScreen } from '../../../src/onsite/dev-gallery/GalleryScreen';
import {
  buttonLabels,
  PHONE,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

// Nothing of the phone may be touched by the gallery: each of these fails the test if reached.
const mockTouched = jest.fn();
jest.mock('../../../src/onsite/outbox/outbox-db', () => ({
  openOutboxDb: () => {
    mockTouched('onsite.db');
    throw new Error('onsite.db');
  },
}));
jest.mock('../../../src/onsite/outbox/useOutbox', () => ({
  useOutbox: () => {
    mockTouched('outbox');
    throw new Error('outbox');
  },
}));
jest.mock('../../../src/onsite/report/useRecorder', () => ({
  useRecorder: () => {
    mockTouched('recorder');
    throw new Error('recorder');
  },
}));
jest.mock('../../../src/onsite/report/PhotoCaptureScreen', () => ({
  PhotoCaptureScreen: () => {
    mockTouched('camera');
    throw new Error('camera');
  },
}));
jest.mock('../../../src/onsite/presence/presence-db', () => ({
  openPresenceStore: () => {
    mockTouched('presence');
    throw new Error('presence');
  },
}));
jest.mock('../../../src/platform/location', () => ({
  hasLocationAccess: () => mockTouched('location'),
  askLocationAccess: () => mockTouched('location'),
  currentReading: () => mockTouched('location'),
}));
jest.mock('../../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => {
    mockTouched('session');
    throw new Error('session');
  },
}));

const root = path.resolve(__dirname, '..', '..', '..');
const BANNER = 'DATOS DE PRUEBA — solo desarrollo';

beforeEach(() => {
  mockTouched.mockClear();
  global.fetch = jest.fn(() => {
    mockTouched('network');
    return Promise.reject(new Error('network'));
  });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('the development gallery', () => {
  it('lists every state, and each opens under the banner with nothing of the phone touched', () => {
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    const states = buttonLabels(renderer).filter(label => label !== 'Volver');
    expect(states.length).toBeGreaterThanOrEqual(19);
    for (const state of states) {
      press(renderer, state);
      expect([state, textsOf(renderer).includes(BANNER)]).toEqual([
        state,
        true,
      ]);
      press(renderer, 'Volver a la galería');
      expect(textsOf(renderer)).toContain('Galería de pantallas');
    }
    expect(mockTouched).not.toHaveBeenCalled();
  });

  it('every sheet state closes in the gallery: back, its own close, and the account’s «Cerrar sesión» opens the real sheet', () => {
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    const sheets = [
      ['Cambiar mi PIN', 'Cancelar'],
      ['Cambiar mi PIN · acceso bloqueado, hay que restablecerlo', 'Cancelar'],
      ['Eliminar mi cuenta · lo que pasa, antes de confirmar', 'No pedirlo'],
      ['Eliminar mi cuenta · enviando', 'No pedirlo'],
      ['Eliminar mi cuenta · solicitud enviada', 'Cerrar'],
      ['Eliminar mi cuenta · sin señal', 'No pedirlo'],
      [
        'Eliminar mi cuenta · la cuenta no está ligada a una persona',
        'No pedirlo',
      ],
      ['Eliminar mi cuenta · el servicio no responde', 'No pedirlo'],
      ['Salir de esta cuenta · con reportes sin enviar', 'No salir'],
      ['Salir de esta cuenta · sin reportes sin enviar', 'No salir'],
      [
        'Salir de esta cuenta · sin señal (no se puede enviar primero)',
        'No salir',
      ],
      ['Salir de esta cuenta · no se pudieron contar', 'No salir'],
    ] as const;
    for (const [state, closeButton] of sheets) {
      for (const how of ['button', 'back'] as const) {
        press(renderer, state);
        if (how === 'button') press(renderer, closeButton);
        else {
          act(() =>
            renderer.root
              .findByType(require('react-native').Modal)
              .props.onRequestClose(),
          );
        }
        expect([
          state,
          how,
          textsOf(renderer).includes('Galería de pantallas'),
        ]).toEqual([state, how, true]);
      }
    }
    // Mi cuenta (a cédula session): the PIN row is there, «Cerrar sesión» opens the sheet and «No salir» closes only the sheet.
    press(
      renderer,
      'Mi cuenta (cédula: con «Cambiar mi PIN»; Cerrar sesión abre la hoja)',
    );
    expect(buttonLabels(renderer)).toContain('Cambiar mi PIN');
    press(renderer, 'Cerrar sesión');
    expect(textsOf(renderer)).toContain('Salir de esta cuenta');
    press(renderer, 'No salir');
    expect(textsOf(renderer)).not.toContain('SALIR DE ESTA CUENTA');
    press(renderer, 'Volver a la galería');
    // An email session has no PIN row.
    press(renderer, 'Mi cuenta · sesión de correo (sin «Cambiar mi PIN»)');
    expect(buttonLabels(renderer)).not.toContain('Cambiar mi PIN');
  });

  it('the filled «Primera vez» has the 8-digit key in two groups of four, and its fields take typing (digits only)', () => {
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    const title = buttonLabels(renderer).find(label =>
      label.startsWith('Primera vez · lleno'),
    ) as string;
    expect(title).toBeDefined();
    press(renderer, title);
    const key = () =>
      renderer.root.find(
        n =>
          n.props.accessibilityLabel === 'Clave temporal (8 números)' &&
          typeof n.props.onChangeText === 'function',
      );
    expect(key().props.value).toBe('4829 1637');
    act(() => key().props.onChangeText('12a3 4567 89'));
    expect(key().props.value).toBe('1234 5678');
  });

  it('shows every state of «Entrar a reportar», «Primera vez» and «Cambiar mi PIN», with made-up people only', () => {
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    const shown = (state: string) => {
      press(renderer, state);
      const texts = textsOf(renderer);
      press(renderer, 'Volver a la galería');
      return texts;
    };
    expect(shown('Entrar a reportar')).toEqual(
      expect.arrayContaining([
        BANNER,
        'Persona de prueba',
        'Cédula terminada en 0000',
        'PIN',
      ]),
    );
    expect(
      shown('Entrar a reportar · la cédula del perfil no se lee (se escribe)'),
    ).toContain('Cédula');
    expect(shown('Entrar a reportar · cédula o PIN incorrectos')).toContain(
      'La cédula o el PIN no son correctos. Verifica que la cédula de tu perfil de asistencia sea la de tu registro. Si te equivocas varias veces, este teléfono se bloquea un rato.',
    );
    expect(shown('Entrar a reportar · bloqueado por intentos')).toEqual(
      expect.arrayContaining([
        'Este teléfono se bloqueó un rato por demasiados intentos. Intenta de nuevo en 15 min.',
        'Es solo este teléfono: tu acceso sigue igual.',
      ]),
    );
    expect(
      shown('Entrar a reportar · acceso bloqueado, hay que restablecerlo'),
    ).toContain(
      'Acceso bloqueado. Pídele a tu residente o a la oficina que restablezca tu acceso.',
    );
    expect(shown('Entrar a reportar · muchos teléfonos entrando')).toContain(
      'Hay muchos teléfonos entrando ahora. Intenta de nuevo en 5 min.',
    );
    expect(
      shown('Entrar a reportar · la activación de cuentas no está disponible'),
    ).toContain(
      'La activación de cuentas no está disponible por ahora. Intenta más tarde.',
    );
    expect(
      shown('Entrar a reportar · no pudimos conectar (señal o servicio)'),
    ).toContain(
      'No pudimos conectar. Puede ser la señal o el servicio. Intenta de nuevo.',
    );
    expect(shown('Entrar a reportar · el servicio no responde')).toContain(
      'El servicio no responde. Intenta en unos minutos.',
    );
    expect(shown('Entrar a reportar · actualiza la app')).toContain(
      'Actualiza la app para continuar.',
    );
    expect(shown('Entrar a reportar · te restablecieron el acceso')).toContain(
      'La oficina o tu residente restableció tu acceso. Entra otra vez con tu cédula y tu PIN, o con la clave temporal si te dieron una.',
    );
    expect(shown('Entrar a reportar · tu acceso ya no está activo')).toContain(
      'Tu acceso ya no está activo. Si es un error, habla con la oficina.',
    );
    expect(shown('Entrar a reportar · el motivo no se sabe')).toContain(
      'Este teléfono ya no tiene acceso: entraste en otro teléfono, o tu acceso cambió. Si es un error, habla con la oficina.',
    );
    expect(
      shown('Cambiar mi PIN · acceso bloqueado, hay que restablecerlo'),
    ).toContain(
      'Tu PIN está bloqueado. Pídele a tu residente o a la oficina que restablezca tu acceso.',
    );
    expect(shown('Todavía no tienes obra asignada')).toContain(
      'Revisar de nuevo',
    );
    expect(shown('Entrar a reportar · todavía no disponible')).toContain(
      'Entrar con cédula todavía no está disponible. Intenta más tarde.',
    );
    expect(shown('Entrar a reportar · sin señal')).toContain(
      'Sin señal. Para entrar la primera vez la necesitas; después todo funciona sin ella.',
    );
    expect(shown('Entrar a reportar · la autorización cambió')).toContain(
      'La autorización de datos cambió. Léela y acéptala para entrar.',
    );
    expect(shown('Entrar a reportar · entraste en otro teléfono')).toContain(
      'Entraste en otro teléfono. Este ya no tiene acceso.',
    );
    expect(shown('Entrar a reportar · sin marca de hoy')).toContain(
      'Marca tu entrada primero',
    );
    expect(shown('Entrar a reportar · sin perfil de asistencia')).toContain(
      'Primero tu asistencia',
    );
    expect(shown('Primera vez')).toEqual(
      expect.arrayContaining([
        BANNER,
        'Clave temporal (8 números)',
        'Elige tu PIN',
        'Repite tu PIN',
      ]),
    );
    expect(shown('Primera vez · PIN demasiado fácil')).toContain(
      'Elige un PIN menos fácil de adivinar',
    );
    expect(shown('Primera vez · clave incorrecta o vencida')).toContain(
      'La cédula o la clave temporal no son correctas, o la clave ya venció. Si ya elegiste tu PIN, entra con él. Si te equivocas varias veces, este teléfono se bloquea un rato.',
    );
    expect(
      shown('Primera vez · todavía no disponible (autorización sin terminar)'),
    ).toContain('Se abre pronto');
    expect(shown('Cambiar mi PIN')).toEqual(
      expect.arrayContaining([
        'PIN de ahora',
        'PIN nuevo',
        'Repite el PIN nuevo',
      ]),
    );
    expect(
      shown('Cuenta de otra persona (otro perfil tiene el teléfono)'),
    ).toContain(
      'Esta cuenta es de Persona de prueba. Para abrirla, esa persona debe marcar con su cara.',
    );
    expect(
      shown('Cuenta de otra persona · sin poder comprobar quién eres'),
    ).toContain('No pudimos comprobar quién usa este teléfono.');
    expect(
      shown('Cuenta de otra persona · su perfil ya no está en el teléfono'),
    ).toContain(
      'La persona que entró en esta cuenta ya no está en este teléfono.',
    );
    expect(
      shown('Cuenta de otra persona · no se sabe quién la activó'),
    ).toContain(
      'No sabemos quién entró en esta cuenta en este teléfono. Para usarla, sal de ella y entra otra vez con tu cédula y tu PIN.',
    );
    expect(
      shown(
        'Inicio · invitación a entrar a reportar (ya hay perfil de asistencia)',
      ),
    ).toContain('¿Reportas en tu obra?');
    expect(mockTouched).not.toHaveBeenCalled();
  });

  it('shows the signed-in screens a reporter sees: the home in its states, the guide, Avisos and the account', () => {
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    expect(buttonLabels(renderer)).toEqual(
      expect.arrayContaining([
        'Casa · en reposo',
        'Casa · grabando',
        'Casa · capturado sin enviar',
        'Casa · enviado, con lo que oyó la revisión',
        'Casa · captura pendiente (still_writing)',
        'Casa · captura pendiente (file_missing)',
        'Buscando tu obra (sin señal)',
        'Qué contar · mediodía',
        'Avisos · por enviar',
        'Mi registro',
        'Qué registra la app',
        'Mi cuenta (cédula: con «Cambiar mi PIN»; Cerrar sesión abre la hoja)',
      ]),
    );
    press(renderer, 'Casa · grabando');
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([BANNER, '1:12', 'Toca para parar']),
    );
  });

  it('shows the SST’s home and the storekeeper’s home and report, with their own points', () => {
    // The safety report is named for the moment of the day: the test says it at noon, whatever hour it runs.
    jest.useFakeTimers({
      now: new Date('2026-12-02T12:30:00-05:00'),
      advanceTimers: true,
    });
    const backHandlers: Array<() => boolean | null | undefined> = [];
    jest
      .spyOn(require('react-native').BackHandler, 'addEventListener')
      .mockImplementation((...args: unknown[]) => {
        const handler = args[1] as () => boolean;
        backHandlers.push(handler);
        return {
          remove: () => backHandlers.splice(backHandlers.indexOf(handler), 1),
        };
      });
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    const shown = (state: string) => {
      press(renderer, state);
      const texts = textsOf(renderer);
      const buttons = buttonLabels(renderer);
      press(renderer, 'Volver a la galería');
      return { texts, buttons };
    };
    const sstIdle = shown('Casa de SST · en reposo');
    expect(sstIdle.texts).toEqual(
      expect.arrayContaining([
        BANNER,
        'SST',
        '0000 · Obra de prueba',
        'Reporte de seguridad del mediodía',
      ]),
    );
    expect(sstIdle.buttons).toContain(
      'Qué contar. Charla · Protección y permisos · Riesgos · Incidentes · Pendientes',
    );
    expect(
      shown('Casa de SST · enviado, con lo que oyó la revisión').texts,
    ).toEqual(
      expect.arrayContaining([
        BANNER,
        'Entendí',
        '✓ Charla',
        'Te faltó contar',
        'Pendientes',
      ]),
    );
    expect(shown('Qué contar · seguridad, mañana').texts).toEqual(
      expect.arrayContaining([BANNER, '1 · Charla', 'La charla de hoy']),
    );
    const store = shown('Casa del almacenista');
    expect(store.texts).toEqual(
      expect.arrayContaining([
        BANNER,
        'Almacenista',
        '0000 · Obra de prueba',
        'Reporte del almacén',
      ]),
    );
    expect(store.buttons).toContain('REPORTE DE AUDIO. Cómo va el almacén');
    expect(
      shown('Casa del almacenista · enviado, con lo que oyó la revisión').texts,
    ).toEqual(
      expect.arrayContaining([BANNER, 'Entendí', '✓ Movimientos', 'Novedades']),
    );
    // «REPORTE DE AUDIO» opens the store's report, as on the real home; its arrow and the phone's back come home.
    press(renderer, 'Casa del almacenista');
    press(renderer, 'REPORTE DE AUDIO');
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([BANNER, 'Reporte del almacén']),
    );
    const arrow = renderer.root.find(
      node =>
        node.props.accessibilityLabel === 'Volver' &&
        typeof node.props.onPress === 'function',
    );
    act(() => {
      arrow.props.onPress();
    });
    expect(textsOf(renderer)).toContain('0000 · Obra de prueba');
    press(renderer, 'REPORTE DE AUDIO');
    act(() => {
      backHandlers[backHandlers.length - 1]();
    });
    expect(textsOf(renderer)).toContain('0000 · Obra de prueba');
    expect(textsOf(renderer)).toContain(BANNER);
    press(renderer, 'Volver a la galería');
    expect(shown('Reporte del almacén').texts).toEqual(
      expect.arrayContaining([
        BANNER,
        'Reporte del almacén',
        'Qué entró y salió que no registraste',
      ]),
    );
    expect(shown('Reporte del almacén · grabando').texts).toEqual(
      expect.arrayContaining([BANNER, '1:12', 'Toca para parar']),
    );
    expect(shown('Qué contar · almacén').texts).toEqual(
      expect.arrayContaining([BANNER, '1 · Movimientos']),
    );
    expect(mockTouched).not.toHaveBeenCalled();
  });

  it('shows the hours: the home with and without marks, and «Jornada» running, closed, empty and with no face', () => {
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    const shown = (state: string) => {
      press(renderer, state);
      const texts = textsOf(renderer);
      const buttons = buttonLabels(renderer);
      press(renderer, 'Volver a la galería');
      return { texts, buttons };
    };
    expect(shown('Casa · Jornada sin marcas hoy').buttons).toEqual(
      expect.arrayContaining([
        'Jornada. Perfil: Residente de prueba',
        'Mi registro. Lo que registra la app y tu cuenta',
      ]),
    );
    expect(
      shown('Casa · Jornada corriendo, con el tiempo extra del mes').buttons,
    ).toEqual(
      expect.arrayContaining([
        'Jornada de Residente de prueba. Entrada 7:02 a. m. · lleva 9 h 12 min',
        'Mi registro. Tiempo extra estimado de Residente de prueba en diciembre: 5 h 42 min.',
      ]),
    );
    // The storekeeper's sample is the storekeeper's: no resident's name on it.
    const storeJornada = shown('Casa del almacenista · Jornada cerrada');
    expect(storeJornada.buttons).toContain(
      'Jornada de Almacenista de prueba. Entrada 6:58 a. m. · salida 5:26 p. m.',
    );
    expect(
      [...storeJornada.texts, ...storeJornada.buttons].join(' '),
    ).not.toMatch(/Residente/);
    expect(shown('Jornada · corriendo').texts).toEqual(
      expect.arrayContaining([
        BANNER,
        'Jueves 10 de diciembre',
        'Residente de prueba lleva 9 h 12 min desde su entrada.',
        'Tiempo extra estimado: 1 h 12 min.',
        'Lo aprueba tu líder.',
        'Jornada de Residente de prueba',
        'Tiempo extra estimado de Residente de prueba en diciembre',
        '5 h 42 min',
        'Con las marcas de este teléfono.',
        'No cuenta turnos que terminan al día siguiente ni festivos.',
      ]),
    );
    expect(
      shown('Casa · Jornada con dos perfiles en el teléfono').buttons,
    ).toEqual(
      expect.arrayContaining([
        'Jornada de Residente de prueba. Entrada 7:02 a. m. · lleva 9 h 12 min',
        'Mi registro. Lo que registra la app y tu cuenta',
      ]),
    );
    expect(shown('Jornada · día cerrado').texts).toContain(
      'Jornada de hoy de Residente de prueba: 10 h 28 min.',
    );
    expect(shown('Jornada · sin marcas').buttons).toContain('MARCAR ENTRADA');
    expect(shown('Jornada · sin cara inscrita').buttons).toContain(
      'INSCRIBIR MI CARA. Para marcar tu entrada y tu salida',
    );
    expect(shown('Mi registro · con el tiempo extra del mes').texts).toEqual(
      expect.arrayContaining([
        BANNER,
        'Tiempo extra estimado de Residente de prueba en diciembre: 5 h 42 min.',
        'Con las marcas de este teléfono.',
        'Lo aprueba tu líder.',
      ]),
    );
    expect(mockTouched).not.toHaveBeenCalled();
  });

  it('shows «Avisos» with what waits and what she asked for, open and resolved, kept without signal, empty — and the card’s count', () => {
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    const shown = (state: string) => {
      press(renderer, state);
      const texts = textsOf(renderer);
      const buttons = buttonLabels(renderer);
      press(renderer, 'Volver a la galería');
      return { texts, buttons };
    };
    const pending = shown('Avisos · por enviar').texts;
    expect(pending).toEqual(
      expect.arrayContaining([
        BANNER,
        'Por enviar',
        'Lo que pediste',
        'Prensaestopas BT de prueba',
        'Abierto desde el 8 de diciembre',
        'Resuelto el 9 de diciembre por Coordinador de prueba',
      ]),
    );
    expect(pending.indexOf('Por enviar')).toBeLessThan(
      pending.indexOf('Lo que pediste'),
    );
    expect(
      shown('Avisos · lo que pediste, sin señal (la copia guardada)').texts,
    ).toEqual(
      expect.arrayContaining([
        'Copia del 10 de diciembre, 10:20 a. m.',
        'Se actualiza cuando haya señal.',
      ]),
    );
    expect(shown('Avisos · todavía no ha pedido nada').texts).toContain(
      'Cuando pidas algo en un reporte, aquí ves en qué va.',
    );
    expect(shown('Casa · Avisos con dos resueltos nuevos').buttons).toContain(
      'Avisos. 2 nuevos. Resuelto: Cable de 4 mm de prueba',
    );
    expect(mockTouched).not.toHaveBeenCalled();
  });

  it('shows her reports on time on «Mi registro» and its card: fresh, kept without signal, and none until something is expected', () => {
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    const shown = (state: string) => {
      press(renderer, state);
      const texts = textsOf(renderer);
      const buttons = buttonLabels(renderer);
      press(renderer, 'Volver a la galería');
      return { texts, buttons };
    };
    expect(
      shown('Mi registro · con reportes a tiempo y el tiempo extra del mes')
        .texts,
    ).toEqual(
      expect.arrayContaining([
        BANNER,
        'Reportes a tiempo en diciembre: 23 de 24.',
        'Cuenta la hora en que grabaste, aunque se haya enviado después.',
        'Tiempo extra estimado de Residente de prueba en diciembre: 5 h 42 min.',
      ]),
    );
    expect(
      shown('Mi registro · reportes a tiempo sin señal (la copia guardada)')
        .texts,
    ).toEqual(
      expect.arrayContaining([
        BANNER,
        'Reportes a tiempo en diciembre: 22 de 23.',
        'Copia del 9 de diciembre, 5:40 p. m.',
        'Se actualiza cuando haya señal.',
      ]),
    );
    expect(
      shown('Casa · Mi registro con reportes a tiempo y el tiempo extra')
        .buttons,
    ).toContain(
      'Mi registro. Reportes a tiempo en diciembre: 23 de 24.\nTiempo extra estimado de Residente de prueba en diciembre: 5 h 42 min.',
    );
    expect(
      shown('Casa · Mi registro sin reportes esperados todavía (sin número)')
        .buttons,
    ).toContain('Mi registro. Lo que registra la app y tu cuenta');
    expect(
      shown('Casa del almacenista · Mi registro con reportes a tiempo').buttons,
    ).toContain('Mi registro. Reportes a tiempo en diciembre: 7 de 8.');
    // Her own number only: nobody else's name, no comparison.
    const record = shown(
      'Mi registro · con reportes a tiempo y el tiempo extra del mes',
    );
    expect(record.texts.join(' ')).not.toMatch(
      /puesto|ranking|tabla|primer|mejor|racha|seguidos/i,
    );
    expect(mockTouched).not.toHaveBeenCalled();
  });

  it('shows «Antes de empezar» and the farm-entry row of «Qué registra la app» in each of their states', () => {
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    const shown = (state: string) => {
      press(renderer, state);
      const texts = textsOf(renderer);
      press(renderer, 'Volver a la galería');
      return texts;
    };
    expect(shown('Antes de empezar · con la app cerrada')).toEqual(
      expect.arrayContaining([
        BANNER,
        'Antes de empezar',
        'ENTENDIDO, CONTINUAR',
        'Ahora no',
      ]),
    );
    expect(
      shown('Antes de empezar · mientras usas la app').join(' '),
    ).toContain('mientras usas la app');
    expect(
      shown('Antes de empezar · el paso de ajustes (Android 11+)'),
    ).toEqual(expect.arrayContaining([BANNER, 'CONTINUAR']));
    expect(shown('Qué registra la app · registro de ingreso activado')).toEqual(
      expect.arrayContaining([
        BANNER,
        'Registro de ingreso a las minigranjas',
        'Activado. Toca para apagarlo.',
      ]),
    );
    expect(shown('Qué registra la app · registro de ingreso apagado')).toEqual(
      expect.arrayContaining([BANNER, 'Apagado. Toca para activarlo.']),
    );
    expect(
      shown(
        'Qué registra la app · registro de ingreso sin permiso de ubicación',
      ),
    ).toEqual(
      expect.arrayContaining([
        BANNER,
        'Activado, sin permiso de ubicación. Puedes darlo en los ajustes del teléfono.',
        'Abrir ajustes',
      ]),
    );
    expect(mockTouched).not.toHaveBeenCalled();
  });

  it('shows the notice of the new name as the attendance Login has it, and ENTENDIDO comes back to the list', () => {
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    press(renderer, 'Aviso del nombre nuevo (sobre el Login de la asistencia)');
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        BANNER,
        'Solé Face ID ahora se llama Klima Onsite',
        'Marcas igual que siempre: con tu cara.',
        'Tus datos siguen en este teléfono.',
      ]),
    );
    // The sheet covers the banner's own way back: its one action is the way back here.
    press(renderer, 'ENTENDIDO');
    expect(textsOf(renderer)).toContain('Galería de pantallas');
    expect(textsOf(renderer)).not.toContain(BANNER);
    expect(mockTouched).not.toHaveBeenCalled();
  });

  it('the banner starts below the status bar, never flush under it', () => {
    const renderer = render(<GalleryScreen onBack={jest.fn()} />);
    press(renderer, 'Mi registro');
    const bannerText = renderer.root.find(
      node =>
        typeof node.type === 'string' &&
        node.type === 'Text' &&
        node.props.children === BANNER,
    );
    let banner = bannerText.parent;
    while (
      banner &&
      !(typeof banner.type === 'string' && banner.type === 'View')
    ) {
      banner = banner.parent;
    }
    const style = Object.assign(
      {},
      ...[banner?.props.style].flat(Infinity).filter(Boolean),
    );
    expect(style.paddingTop).toBeGreaterThanOrEqual(PHONE.insets.top + 8);
  });

  it("the phone's back returns from a sample to the list, then leaves the gallery", () => {
    const backs: Array<() => boolean | null | undefined> = [];
    jest
      .spyOn(require('react-native').BackHandler, 'addEventListener')
      .mockImplementation((...args: unknown[]) => {
        const handler = args[1] as () => boolean;
        backs.push(handler);
        return { remove: () => backs.splice(backs.indexOf(handler), 1) };
      });
    const onBack = jest.fn();
    const renderer = render(<GalleryScreen onBack={onBack} />);
    press(renderer, 'Mi registro');
    let handled: boolean | null | undefined = false;
    act(() => {
      handled = backs[backs.length - 1]();
    });
    expect(handled).toBe(true);
    expect(textsOf(renderer)).toContain('Galería de pantallas');
    press(renderer, 'Volver');
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('its sample data lives only in its folder: no other source file names it', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (full !== path.join(root, 'src', 'onsite', 'dev-gallery')) {
            walk(full);
          }
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          const source = fs.readFileSync(full, 'utf8');
          if (
            /dev-gallery\/samples|\bSAMPLE_(USER|PROJECT|ATTENDANCE|STORE_ATTENDANCE|REPORTS)\b|Obra de prueba|Almacenista de prueba/.test(
              source,
            )
          ) {
            offenders.push(path.relative(root, full));
          }
        }
      }
    };
    walk(path.join(root, 'src'));
    expect(offenders).toEqual([]);
  });

  it('only the root navigator reaches it, through a require behind __DEV__ (the route list, through a type)', () => {
    const reachers: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!full.includes(`${path.sep}dev-gallery`)) walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          if (fs.readFileSync(full, 'utf8').includes('dev-gallery/')) {
            reachers.push(path.relative(root, full));
          }
        }
      }
    };
    walk(path.join(root, 'src'));
    // The navigator requires it behind __DEV__; the route list only names its type (erased).
    expect(reachers.sort()).toEqual([
      path.join('src', 'shell', 'RootNavigator.tsx'),
      path.join('src', 'shell', 'types.ts'),
    ]);
    const navigator = fs.readFileSync(
      path.join(root, 'src', 'shell', 'RootNavigator.tsx'),
      'utf8',
    );
    expect(navigator).not.toMatch(/import[^;]*from\s*'[^']*dev-gallery/);
    expect(navigator).toMatch(
      /if \(__DEV__\) \{\s*return require\(\s*'\.\.\/onsite\/dev-gallery\/GalleryScreen',?\s*\)/,
    );
    // Its name lives with it: the shell's route list does not carry it.
    const routes = fs.readFileSync(
      path.join(root, 'src', 'shell', 'types.ts'),
      'utf8',
    );
    expect(routes).not.toMatch(/'Galeria'/);
    expect(routes).toMatch(/import type \{ GalleryRoute \}/);
  });
});
