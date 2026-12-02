/**
 * @jest-environment node
 */
import React from 'react';
import { TextInput } from 'react-native';
import { act } from 'react-test-renderer';
import { ClaimableRole } from '~/features/people/types';
import { WaitingKind } from '../../../src/onsite/account/account-phase';
import { ClaimView } from '../../../src/onsite/account/ClaimView';
import {
  ClaimStage,
  EMPTY_CLAIM_FORM,
} from '../../../src/onsite/account/claim-form';
import { WaitingMessage } from '../../../src/onsite/account/use-waiting';
import type { WaitingController } from '../../../src/onsite/account/use-waiting';
import { WaitingView } from '../../../src/onsite/account/WaitingView';
import type { ClaimController } from '../../../src/onsite/account/use-claim';
import { JORNADA_TYPE, TextRole } from '../../../src/ui/tokens';
import {
  buttonLabels,
  hasButton,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

const PROFILE = {
  personaId: 7,
  name: 'Juan Pérez',
  cedulaLast4: '7890',
  markedToday: true,
};

function controller(patch: Partial<ClaimController> = {}): ClaimController {
  return {
    stage: ClaimStage.FORM,
    profile: PROFILE,
    consent: { version: '2026-12-03', text: 'Texto de la autorización.' },
    form: EMPTY_CLAIM_FORM,
    problems: {},
    notice: null,
    busy: false,
    setCompany: jest.fn(),
    setRole: jest.fn(),
    setCode: jest.fn(),
    setConsent: jest.fn(),
    submit: jest.fn(async () => undefined),
    reload: jest.fn(),
    ...patch,
  };
}

function claimView(
  c: ClaimController,
  handlers: Partial<
    Record<'onBack' | 'onOpenAttendance' | 'onOffice', jest.Mock>
  > = {},
) {
  return render(
    <ClaimView
      controller={c}
      onBack={handlers.onBack ?? jest.fn()}
      onOpenAttendance={handlers.onOpenAttendance ?? jest.fn()}
      onOffice={handlers.onOffice ?? jest.fn()}
    />,
  );
}

function flatStyle(style: unknown): Record<string, number | string> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

describe('«Activar mi cuenta»', () => {
  it('shows the profile of attendance read-only: the name and the end of the cédula, never all of it', () => {
    const renderer = claimView(controller());
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining(['Juan Pérez', 'Cédula terminada en 7890']),
    );
    expect(textsOf(renderer).join(' ')).not.toMatch(/\d{6,}/);
  });

  it('offers the three roles a claim may ask for, each with a plain description, as one choice', () => {
    const c = controller();
    const renderer = claimView(c);
    const radios = renderer.root.findAll(
      node =>
        node.props.accessibilityRole === 'radio' &&
        typeof node.props.onPress === 'function',
    );
    expect(radios.map(node => node.props.accessibilityLabel)).toEqual([
      'Residente. Llevas la obra y envías el reporte del día.',
      'Almacenista. Llevas el almacén y cuentas lo que entra y sale.',
      'SST. Cuidas la salud y la seguridad de la gente de la obra.',
    ]);
    act(() => radios[1].props.onPress());
    expect(c.setRole).toHaveBeenCalledWith(ClaimableRole.STOREKEEPER);
  });

  it('asks the site’s code, in capitals, and says whose it is', () => {
    const renderer = claimView(controller());
    const code = renderer.root.find(
      node =>
        node.props.accessibilityLabel === 'Código de la obra' &&
        typeof node.props.onChangeText === 'function',
    );
    expect(code.props).toMatchObject({
      autoCapitalize: 'characters',
      autoCorrect: false,
    });
    expect(textsOf(renderer)).toContain('Te lo da tu residente.');
  });

  it('shows the authorization with its version before it is accepted, and accepting is an explicit tap', () => {
    const c = controller();
    const renderer = claimView(c);
    const check = renderer.root.find(
      node => node.props.accessibilityRole === 'checkbox',
    );
    expect(check.props.accessibilityState).toMatchObject({ checked: false });
    act(() => check.props.onPress());
    expect(c.setConsent).toHaveBeenCalledWith(true);
    press(renderer, 'Leer la autorización');
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Texto de la autorización.',
        'Versión 2026-12-03',
      ]),
    );
  });

  it('ENVIAR sends, shows what is missing under its field, and the server’s answer in words that name no cédula', () => {
    const c = controller({
      problems: {
        code: 'Escribe el código de la obra.',
        consent:
          'Para activar tu cuenta tienes que autorizar el uso de tus datos.',
      },
      notice: 'Ese código no es de ninguna obra. Pídeselo a tu residente.',
    });
    const renderer = claimView(c);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Escribe el código de la obra.',
        'Para activar tu cuenta tienes que autorizar el uso de tus datos.',
        'Ese código no es de ninguna obra. Pídeselo a tu residente.',
      ]),
    );
    press(renderer, 'ENVIAR');
    expect(c.submit).toHaveBeenCalledTimes(1);
  });

  it('while sending, ENVIAR is busy and the fields cannot be edited', () => {
    const renderer = claimView(controller({ busy: true }));
    expect(
      renderer.root
        .findAllByType(TextInput)
        .every(input => input.props.editable === false),
    ).toBe(true);
    const send = renderer.root.find(
      node =>
        node.props.accessibilityRole === 'button' &&
        String(node.props.accessibilityLabel) === 'ENVIAR',
    );
    expect(send.props.accessibilityState).toMatchObject({ busy: true });
  });

  it('every control is at least 56 dp and every text at least 18 sp', () => {
    const renderer = claimView(controller());
    for (const input of renderer.root.findAllByType(TextInput)) {
      expect(flatStyle(input.props.style).minHeight).toBeGreaterThanOrEqual(56);
      expect(flatStyle(input.props.style).fontSize).toBeGreaterThanOrEqual(18);
    }
    for (const row of renderer.root.findAll(
      node =>
        ['radio', 'checkbox'].includes(String(node.props.accessibilityRole)) &&
        typeof node.props.onPress === 'function',
    )) {
      const style =
        typeof row.props.style === 'function'
          ? row.props.style({ pressed: false })
          : row.props.style;
      expect(flatStyle(style).minHeight).toBeGreaterThanOrEqual(56);
    }
    for (const role of Object.values(TextRole)) {
      expect(JORNADA_TYPE[role].fontSize).toBeGreaterThanOrEqual(18);
    }
  });

  it.each([
    [
      ClaimStage.NEEDS_MARK,
      'Marca tu entrada primero',
      'MARCA TU ENTRADA PRIMERO',
    ],
    [ClaimStage.OFFLINE, 'Necesitas señal', 'MARCAR ASISTENCIA'],
    [ClaimStage.NO_PROFILE, 'Primero tu asistencia', 'MARCAR ASISTENCIA'],
    [
      ClaimStage.BAD_CEDULA,
      'No pudimos usar la cédula de tu perfil',
      'MARCAR ASISTENCIA',
    ],
    [ClaimStage.UNAVAILABLE, 'Se abre pronto', 'MARCAR ASISTENCIA'],
    [
      ClaimStage.CLOSED,
      'Todavía no se reciben solicitudes',
      'MARCAR ASISTENCIA',
    ],
  ])(
    'with nothing to link yet (%s) it says why and the one thing to do is attendance',
    (stage, title, action) => {
      const onOpenAttendance = jest.fn();
      const renderer = claimView(
        controller({
          stage,
          profile: stage === ClaimStage.NO_PROFILE ? null : PROFILE,
        }),
        { onOpenAttendance },
      );
      expect(textsOf(renderer)).toContain(title);
      expect(hasButton(renderer, 'ENVIAR')).toBe(false);
      press(renderer, action);
      expect(onOpenAttendance).toHaveBeenCalledTimes(1);
    },
  );

  it('the offline notice says what still works, in the document’s words', () => {
    const renderer = claimView(controller({ stage: ClaimStage.OFFLINE }));
    expect(textsOf(renderer)).toContain(
      'Necesitas señal para activar tu cuenta. Sin señal puedes marcar asistencia, como siempre.',
    );
  });

  it('has «Soy de la oficina» in every stage, and «¿No eres tú?» goes to attendance’s change of account', () => {
    for (const stage of [
      ClaimStage.FORM,
      ClaimStage.NEEDS_MARK,
      ClaimStage.OFFLINE,
    ]) {
      const onOffice = jest.fn();
      const renderer = claimView(controller({ stage }), { onOffice });
      press(renderer, 'Soy de la oficina');
      expect(onOffice).toHaveBeenCalledTimes(1);
    }
    const onOpenAttendance = jest.fn();
    const renderer = claimView(controller(), { onOpenAttendance });
    press(renderer, '¿No eres tú? Cambiar de cuenta');
    expect(onOpenAttendance).toHaveBeenCalledTimes(1);
  });
});

function waitingController(
  patch: Partial<WaitingController> = {},
): WaitingController {
  return {
    message: null,
    asking: false,
    cancelling: false,
    leaving: false,
    askAgain: jest.fn(async () => undefined),
    cancelRequest: jest.fn(async () => undefined),
    leave: jest.fn(async () => undefined),
    ...patch,
  };
}

function waitingView(kind: WaitingKind, c = waitingController()) {
  const onMarkAttendance = jest.fn();
  const onSendAgain = jest.fn();
  const renderer = render(
    <WaitingView
      kind={kind}
      controller={c}
      onMarkAttendance={onMarkAttendance}
      onSendAgain={onSendAgain}
    />,
  );
  return { renderer, c, onMarkAttendance, onSendAgain };
}

describe('the account that waits', () => {
  it('«Esperando aprobación»: attendance first, then asking again, then (quietly) cancelling', () => {
    const { renderer, c, onMarkAttendance } = waitingView(WaitingKind.PENDING);
    expect(textsOf(renderer)).toContain('Esperando aprobación');
    expect(buttonLabels(renderer).slice(0, 3)).toEqual([
      'MARCAR ASISTENCIA',
      'PREGUNTAR OTRA VEZ',
      'Cancelar mi solicitud',
    ]);
    press(renderer, 'MARCAR ASISTENCIA');
    expect(onMarkAttendance).toHaveBeenCalledTimes(1);
    press(renderer, 'PREGUNTAR OTRA VEZ');
    expect(c.askAgain).toHaveBeenCalledTimes(1);
  });

  it('does not promise that «tu residente» approves: it may be the site or the office', () => {
    const { renderer } = waitingView(WaitingKind.PENDING);
    const text = textsOf(renderer).join(' ');
    expect(text).toContain(
      'Alguien de tu obra o de la oficina debe aprobarte.',
    );
    expect(text.toLowerCase()).not.toContain('tu residente o');
    expect(text.toLowerCase()).not.toContain('con un toque');
  });

  it('cancelling asks first, and keeping the request is one tap', () => {
    const { renderer, c } = waitingView(WaitingKind.PENDING);
    press(renderer, 'Cancelar mi solicitud');
    expect(c.cancelRequest).not.toHaveBeenCalled();
    expect(textsOf(renderer)).toContain('¿Cancelar tu solicitud?');
    press(renderer, 'SÍ, CANCELAR MI SOLICITUD');
    expect(c.cancelRequest).toHaveBeenCalledTimes(1);
  });

  it.each([
    [WaitingMessage.NOT_YET, 'Todavía no la aprueban.'],
    [WaitingMessage.OFFLINE, 'Sin señal. Preguntamos cuando vuelva.'],
    [WaitingMessage.CANCEL_OFFLINE, 'Para cancelar necesitas señal.'],
  ])('says %s in its own words', (message, line) => {
    const { renderer } = waitingView(
      WaitingKind.PENDING,
      waitingController({ message }),
    );
    expect(textsOf(renderer)).toContain(line);
  });

  it('an approved account without its role yet offers to open it, and attendance', () => {
    const { renderer, c } = waitingView(WaitingKind.APPROVED);
    expect(textsOf(renderer)).toContain('Tu cuenta fue aprobada');
    press(renderer, 'ABRIR MI CUENTA');
    expect(c.askAgain).toHaveBeenCalledTimes(1);
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
  });

  it('a refused claim does not say why, nor anything of a cédula, and can be sent again', () => {
    const { renderer, onSendAgain } = waitingView(WaitingKind.REJECTED);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'No aprobaron tu cuenta',
        'Puede ser la obra o los datos. Habla con tu residente y envía otra vez.',
      ]),
    );
    expect(textsOf(renderer).join(' ').toLowerCase()).not.toContain('cédula');
    press(renderer, 'ENVIAR DE NUEVO');
    expect(onSendAgain).toHaveBeenCalledTimes(1);
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
  });

  it('a deactivated account says so, keeps attendance, and can leave the account', () => {
    const { renderer, c } = waitingView(WaitingKind.DEACTIVATED);
    expect(textsOf(renderer)).toContain('Tu cuenta está desactivada');
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
    press(renderer, 'Salir de esta cuenta');
    expect(c.leave).toHaveBeenCalledTimes(1);
  });

  it('every state keeps attendance one tap away', () => {
    for (const kind of Object.values(WaitingKind)) {
      const { renderer } = waitingView(kind);
      expect([kind, hasButton(renderer, 'MARCAR ASISTENCIA')]).toEqual([
        kind,
        true,
      ]);
    }
  });
});
