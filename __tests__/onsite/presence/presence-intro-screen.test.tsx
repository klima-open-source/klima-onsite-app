/**
 * @jest-environment node
 */
import React from 'react';
import { PresenceIntroScreen } from '../../../src/onsite/presence/PresenceIntroScreen';
import {
  buttonLabels,
  findButton,
  flush,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

describe('«Antes de empezar»', () => {
  it('says what the record is with the approved words, in order', () => {
    const renderer = render(
      <PresenceIntroScreen
        onContinue={async () => undefined}
        onNotNow={() => undefined}
      />,
    );
    expect(textsOf(renderer)).toEqual([
      'Antes de empezar',
      'La app sabe cuándo llegas a una minigranja',
      'Así te recuerda marcar y tus horas quedan bien contadas.',
      'Queda tu registro de ingreso',
      'Qué granja y a qué hora. Lo ves en Mi registro.',
      'No te sigue',
      'Fuera de las minigranjas no se registra dónde estás.',
      'ENTENDIDO, CONTINUAR',
      'Ahora no',
    ]);
    expect(buttonLabels(renderer)).toEqual(['ENTENDIDO, CONTINUAR', 'Ahora no']);
  });

  it('«Ahora no» answers at once', () => {
    const onNotNow = jest.fn();
    const renderer = render(
      <PresenceIntroScreen
        onContinue={async () => undefined}
        onNotNow={onNotNow}
      />,
    );
    press(renderer, 'Ahora no');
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
    const onNotNow = jest.fn();
    const renderer = render(
      <PresenceIntroScreen onContinue={onContinue} onNotNow={onNotNow} />,
    );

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
});
