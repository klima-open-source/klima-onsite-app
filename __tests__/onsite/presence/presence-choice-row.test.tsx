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
import { StyleSheet } from 'react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import { MenuRow } from '../../../src/ui/MenuRow';
import {
  findButton,
  hasButton,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

function flatStyle(node: ReactTestInstance): Record<string, unknown> {
  const { style } = node.props;
  return (StyleSheet.flatten(
    typeof style === 'function' ? style({ pressed: false }) : style,
  ) ?? {}) as Record<string, unknown>;
}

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

  it('without the permission, «Abrir ajustes» is a button of its own under the switch — not a second tap target beside it squeezing the words', () => {
    const view = screen(PresenceChoice.ON_WITHOUT_LOCATION);
    const [row] = view.renderer.root.findAllByType(MenuRow);
    // The switch's row gives its whole width to the words: nothing beside them but its box.
    expect(row.props.action).toBeUndefined();
    const settings = findButton(view.renderer, 'Abrir ajustes');
    expect(row.findAll(node => node === settings)).toHaveLength(0);
    // A real button, as tall as the others of the field screens, that reads as one.
    expect(
      settings.findAll(
        node =>
          typeof node.type === 'string' &&
          node.type === 'Text' &&
          node.props.children === 'Abrir ajustes',
      ),
    ).toHaveLength(1);
    expect(flatStyle(settings).minHeight).toBeGreaterThanOrEqual(56);
    act(() => {
      settings.props.onPress();
    });
    expect(view.onOpenSettings).toHaveBeenCalledTimes(1);
    expect(view.onTurnOff).not.toHaveBeenCalled();
  });

  it('without the permission, the long sentence goes on its own lines under the switch’s row: the row keeps to its title and its 56 dp (emulator runs 8 and 9)', () => {
    const view = screen(PresenceChoice.ON_WITHOUT_LOCATION);
    const [row] = view.renderer.root.findAllByType(MenuRow);
    expect(row.props.label).toBe(PRESENCE_CHOICE_TEXTS.label);
    expect(row.props.detail).toBeUndefined();
    expect(flatStyle(view.switches[0]).minHeight).toBeGreaterThanOrEqual(56);
    const sentence = view.renderer.root.find(
      node =>
        typeof node.type === 'string' &&
        node.type === 'Text' &&
        node.props.children === PRESENCE_CHOICE_TEXTS.onWithoutLocation,
    );
    // Not beside the switch: outside its row.
    expect(row.findAll(node => node === sentence)).toHaveLength(0);
    // Read in this order: the switch, the sentence, then «Abrir ajustes».
    const texts = textsOf(view.renderer);
    const at = (text: string) => texts.indexOf(text);
    expect(at(PRESENCE_CHOICE_TEXTS.label)).toBeLessThan(
      at(PRESENCE_CHOICE_TEXTS.onWithoutLocation),
    );
    expect(at(PRESENCE_CHOICE_TEXTS.onWithoutLocation)).toBeLessThan(
      at('Abrir ajustes'),
    );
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
