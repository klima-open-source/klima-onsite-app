/**
 * @jest-environment node
 *
 * The row of «Qué registra la app» where the person turns the farm-entry
 * record on or off: their answer, said in words and as the switch's state.
 */
import React from 'react';
import { act } from 'react-test-renderer';
import { WhatWeRecordScreen } from '../../../src/onsite/home/WhatWeRecordScreen';
import { PresenceChoice } from '../../../src/onsite/presence/presence-controller';
import { PRESENCE_CHOICE_TEXTS } from '../../../src/onsite/presence/texts';
import {
  hasButton,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

function screen(choice: PresenceChoice) {
  const onTurnOn = jest.fn();
  const onTurnOff = jest.fn();
  const onOpenSettings = jest.fn();
  const renderer = render(
    <WhatWeRecordScreen
      onBack={jest.fn()}
      presence={{ choice, onTurnOn, onTurnOff, onOpenSettings }}
    />,
  );
  const switches = renderer.root.findAll(
    node =>
      node.props.accessibilityRole === 'switch' &&
      typeof node.props.onPress === 'function',
  );
  const toggle = () =>
    act(() => {
      switches[0].props.onPress();
    });
  return { renderer, switches, toggle, onTurnOn, onTurnOff, onOpenSettings };
}

describe('«Registro de ingreso a las minigranjas» on «Qué registra la app»', () => {
  it('on: says so, the switch is checked, and a tap turns it off', () => {
    const view = screen(PresenceChoice.ON);
    expect(textsOf(view.renderer)).toEqual(
      expect.arrayContaining([
        PRESENCE_CHOICE_TEXTS.label,
        PRESENCE_CHOICE_TEXTS.on,
      ]),
    );
    expect(view.switches).toHaveLength(1);
    expect(view.switches[0].props.accessibilityState).toMatchObject({
      checked: true,
    });
    view.toggle();
    expect(view.onTurnOff).toHaveBeenCalledTimes(1);
    expect(view.onTurnOn).not.toHaveBeenCalled();
  });

  it('off: says so, the switch is not checked, and a tap turns it on', () => {
    const view = screen(PresenceChoice.OFF);
    expect(textsOf(view.renderer)).toEqual(
      expect.arrayContaining([
        PRESENCE_CHOICE_TEXTS.label,
        PRESENCE_CHOICE_TEXTS.off,
      ]),
    );
    expect(view.switches[0].props.accessibilityState).toMatchObject({
      checked: false,
    });
    view.toggle();
    expect(view.onTurnOn).toHaveBeenCalledTimes(1);
    expect(view.onTurnOff).not.toHaveBeenCalled();
  });

  it('on without the location permission: says exactly that, offers «Abrir ajustes», and a tap still turns it off', () => {
    const view = screen(PresenceChoice.ON_WITHOUT_LOCATION);
    expect(textsOf(view.renderer)).toEqual(
      expect.arrayContaining([
        PRESENCE_CHOICE_TEXTS.label,
        'Activado, sin permiso de ubicación. Puedes darlo en los ajustes del teléfono.',
        'Abrir ajustes',
      ]),
    );
    expect(view.switches[0].props.accessibilityState).toMatchObject({
      checked: true,
    });
    press(view.renderer, 'Abrir ajustes');
    expect(view.onOpenSettings).toHaveBeenCalledTimes(1);
    view.toggle();
    expect(view.onTurnOff).toHaveBeenCalledTimes(1);
    expect(view.onTurnOn).not.toHaveBeenCalled();
  });

  it('only that state offers the settings', () => {
    for (const choice of [PresenceChoice.ON, PresenceChoice.OFF]) {
      expect([choice, hasButton(screen(choice).renderer, 'Abrir ajustes')]).toEqual([
        choice,
        false,
      ]);
    }
  });

  it('not for this person: no row, and the static lists stay as they are', () => {
    const view = screen(PresenceChoice.NONE);
    expect(view.switches).toHaveLength(0);
    expect(textsOf(view.renderer)).not.toContain(PRESENCE_CHOICE_TEXTS.label);
    expect(textsOf(view.renderer)).toContain(
      'Cuándo entras o sales de una minigranja de la empresa',
    );
  });
});
