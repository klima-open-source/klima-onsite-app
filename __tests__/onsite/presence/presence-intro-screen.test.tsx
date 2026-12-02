/**
 * @jest-environment node
 */
import React from 'react';
import { PresenceIntroStep } from '../../../src/onsite/presence/presence-controller';
import { PresenceIntroScreen } from '../../../src/onsite/presence/PresenceIntroScreen';
import {
  buttonLabels,
  findButton,
  flush,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

function screen(
  props: Partial<React.ComponentProps<typeof PresenceIntroScreen>> = {},
) {
  return render(
    <PresenceIntroScreen
      step={PresenceIntroStep.INTRO}
      withAppClosed
      onContinue={async () => undefined}
      onNotNow={() => undefined}
      onBackground={() => undefined}
      {...props}
    />,
  );
}

describe('«Antes de empezar»', () => {
  it('says that the app uses the location, also with the app closed, what for and what it does not do — the reviewed words, in order', () => {
    expect(textsOf(screen())).toEqual([
      'Antes de empezar',
      'La app sabe cuándo llegas a una minigranja',
      'Usa la ubicación del teléfono, también con la app cerrada o sin usarla, para anotar cuándo entras y sales de las minigranjas de la empresa. Así te recuerda marcar y tus horas quedan bien contadas.',
      'Queda tu registro de ingreso',
      'Qué minigranja y a qué hora. También sirve para la seguridad de las instalaciones.',
      'No te sigue',
      'Lejos de las minigranjas no se anota nada, y tu ubicación no sale del teléfono.',
      'ENTENDIDO, CONTINUAR',
      'Ahora no',
    ]);
    expect(buttonLabels(screen())).toEqual(['ENTENDIDO, CONTINUAR', 'Ahora no']);
  });

  it('a build that records only while the app is in use says so (iOS today; Android without the background build)', () => {
    const texts = textsOf(screen({ withAppClosed: false }));
    expect(texts).toContain(
      'Usa la ubicación del teléfono, mientras usas la app, para anotar cuándo entras y sales de las minigranjas de la empresa. Así te recuerda marcar y tus horas quedan bien contadas.',
    );
    expect(texts.join(' ')).not.toContain('con la app cerrada');
  });

  it('never claims a screen this build does not have', () => {
    expect(textsOf(screen()).join(' ')).not.toContain('Mi registro');
  });

  it('«Ahora no» answers at once', () => {
    const onNotNow = jest.fn();
    press(screen({ onNotNow }), 'Ahora no');
    expect(onNotNow).toHaveBeenCalledTimes(1);
  });

  it('while «continuar» is under way (the system’s dialog), neither button answers again', async () => {
    let finish: (() => void) | undefined;
    const onContinue = jest.fn(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        }),
    );
    const renderer = screen({ onContinue });

    press(renderer, 'ENTENDIDO, CONTINUAR');
    await flush();

    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(findButton(renderer, 'ENTENDIDO, CONTINUAR').props.disabled).toBe(
      true,
    );
    expect(findButton(renderer, 'Ahora no').props.disabled).toBe(true);
    finish?.();
    await flush();
    expect(findButton(renderer, 'Ahora no').props.disabled).toBe(false);
  });

  it('Android 11+: the line before the settings page, and its two answers', () => {
    const onBackground = jest.fn();
    const renderer = screen({ step: PresenceIntroStep.BACKGROUND, onBackground });
    expect(textsOf(renderer)).toEqual([
      'Antes de empezar',
      'En la pantalla que sigue, elige "Permitir todo el tiempo" para que funcione aunque la app esté cerrada.',
      'CONTINUAR',
      'Ahora no',
    ]);
    press(renderer, 'CONTINUAR');
    press(renderer, 'Ahora no');
    expect(onBackground.mock.calls).toEqual([[true], [false]]);
  });
});
