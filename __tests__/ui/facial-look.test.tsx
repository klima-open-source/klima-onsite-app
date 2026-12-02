/**
 * @jest-environment node
 */
import React from 'react';
import { Image, StyleSheet } from 'react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import {
  FLOATING_BAR_BADGE_TEST_ID,
  FloatingBar,
  FLOATING_BAR_CLEARANCE,
  FLOATING_BAR_HEIGHT,
  FLOATING_BAR_LIFT,
  floatingBarPadding,
} from '../../src/ui/FloatingBar';
import { HomeHeader } from '../../src/ui/HomeHeader';
import { PlacePill } from '../../src/ui/PlacePill';
import { RegistryCard, RegistryTone } from '../../src/ui/RegistryCard';
import { SyncBanner } from '../../src/ui/SyncBanner';
import { WeekDayState, WeekStrip } from '../../src/ui/WeekStrip';
import {
  buttonLabels,
  PHONE,
  press,
  render,
  textsOf,
} from '../../test-support/screen';

const ICON = 1;

function styleOf(node: ReactTestInstance): Record<string, unknown> {
  const { style } = node.props;
  return (StyleSheet.flatten(
    typeof style === 'function' ? style({ pressed: false }) : style,
  ) ?? {}) as Record<string, unknown>;
}

/** Everything a screen reader may announce from the images: nothing, they are for the eyes. */
function imagesHidden(renderer: ReturnType<typeof render>): boolean {
  const images = renderer.root.findAllByType(Image);
  return (
    images.length > 0 &&
    images.every(
      image =>
        image.props.accessibilityElementsHidden === true &&
        image.props.importantForAccessibility === 'no',
    )
  );
}

describe('RegistryCard', () => {
  it('pending, a «Marcar» button for the entry; its icon says nothing to a screen reader', () => {
    const onPress = jest.fn();
    const renderer = render(
      <RegistryCard
        tone={RegistryTone.ENTRY}
        title="Entrada"
        icon={ICON}
        doneAt={null}
        pendingLabel="Marcar"
        onPress={onPress}
      />,
    );
    expect(buttonLabels(renderer)).toEqual(['Entrada. Marcar']);
    expect(imagesHidden(renderer)).toBe(true);
    press(renderer, 'Entrada');
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('done, it says the time, in the lime of the entry and the indigo-light of the exit', () => {
    const entry = render(
      <RegistryCard
        tone={RegistryTone.ENTRY}
        title="Entrada"
        icon={ICON}
        doneAt="7:02 a. m."
        pendingLabel="Marcar"
        onPress={jest.fn()}
      />,
    );
    const exit = render(
      <RegistryCard
        tone={RegistryTone.EXIT}
        title="Salida"
        icon={ICON}
        doneAt="5:10 p. m."
        pendingLabel="Marcar"
        onPress={jest.fn()}
      />,
    );
    expect(buttonLabels(entry)).toEqual(['Entrada. 7:02 a. m.']);
    expect(buttonLabels(exit)).toEqual(['Salida. 5:10 p. m.']);
    const background = (renderer: ReturnType<typeof render>) =>
      styleOf(
        renderer.root.find(node => node.props.accessibilityRole === 'button'),
      ).backgroundColor;
    expect(background(entry)).not.toBe(background(exit));
  });

  it('without onPress it only shows the state: no button', () => {
    const renderer = render(
      <RegistryCard
        tone={RegistryTone.EXIT}
        title="Salida"
        icon={ICON}
        doneAt={null}
        pendingLabel="Pendiente"
      />,
    );
    expect(buttonLabels(renderer)).toEqual([]);
    expect(textsOf(renderer)).toEqual(['Salida', 'Pendiente']);
    expect(
      renderer.root.find(node => node.props.accessible === true).props
        .accessibilityLabel,
    ).toBe('Salida. Pendiente');
  });

  it('is 23 dp round with a soft shadow, as the attendance’s', () => {
    const renderer = render(
      <RegistryCard
        tone={RegistryTone.ENTRY}
        title="Entrada"
        icon={ICON}
        doneAt={null}
        pendingLabel="Marcar"
        onPress={jest.fn()}
      />,
    );
    const card = styleOf(
      renderer.root.find(node => node.props.accessibilityRole === 'button'),
    );
    expect(card.borderRadius).toBe(23);
    expect(card.shadowOpacity).toBeLessThanOrEqual(0.07);
    expect(card.minHeight).toBeGreaterThanOrEqual(56);
  });
});

describe('FloatingBar', () => {
  const items = [
    {
      key: 'a',
      label: 'Avisos',
      icon: ICON,
      badge: { count: 2, label: '2 nuevos' },
      onPress: jest.fn(),
    },
    { key: 'b', label: 'Mi registro', icon: ICON, onPress: jest.fn() },
  ];

  it('is one button per item with its word visible, 56 dp tall, and a count that a screen reader says', () => {
    const renderer = render(<FloatingBar items={items} />);
    expect(buttonLabels(renderer)).toEqual(['Avisos. 2 nuevos', 'Mi registro']);
    expect(textsOf(renderer)).toEqual(['2', 'Avisos', 'Mi registro']);
    renderer.root
      .findAll(node => node.props.accessibilityRole === 'button')
      .forEach(button =>
        expect(styleOf(button).minHeight).toBeGreaterThanOrEqual(56),
      );
    expect(
      renderer.root.findAll(
        node => node.props.testID === FLOATING_BAR_BADGE_TEST_ID,
      ),
    ).toHaveLength(2);
    press(renderer, 'Mi registro');
    expect(items[1].onPress).toHaveBeenCalledTimes(1);
  });

  it('floats above the gesture inset, and what scrolls under it keeps room and 16 dp', () => {
    const renderer = render(<FloatingBar items={items} />);
    const bar = styleOf(
      renderer.root.find(node => node.props.testID === 'floating-bar'),
    );
    expect(bar.position).toBe('absolute');
    expect(bar.bottom).toBe(PHONE.insets.bottom + FLOATING_BAR_LIFT);
    expect(FLOATING_BAR_CLEARANCE).toBeGreaterThanOrEqual(16);
    expect(floatingBarPadding(PHONE.insets.bottom)).toBe(
      PHONE.insets.bottom +
        FLOATING_BAR_LIFT +
        FLOATING_BAR_HEIGHT +
        FLOATING_BAR_CLEARANCE,
    );
  });

  it('a disabled item takes no press', () => {
    const onPress = jest.fn();
    const renderer = render(
      <FloatingBar
        items={[
          { key: 'a', label: 'Avisos', icon: ICON, onPress, disabled: true },
        ]}
      />,
    );
    const button = renderer.root.find(
      node => node.props.accessibilityRole === 'button',
    );
    expect(button.props.disabled).toBe(true);
  });
});

describe('WeekStrip', () => {
  const days = [
    {
      key: '2026-12-07',
      initial: 'L',
      number: '7',
      state: WeekDayState.COMPLETE,
      today: false,
      label: 'lunes: entrada y salida',
    },
    {
      key: '2026-12-08',
      initial: 'M',
      number: '8',
      state: WeekDayState.NONE,
      today: true,
      label: 'martes: sin marcas',
    },
  ];

  it('is one element per day that says its state in words, never by colour alone', () => {
    const renderer = render(<WeekStrip days={days} />);
    const spoken = renderer.root
      .findAll(
        node => typeof node.type === 'string' && node.props.accessible === true,
      )
      .map(node => node.props.accessibilityLabel);
    expect(spoken).toEqual(['lunes: entrada y salida', 'martes: sin marcas']);
    expect(textsOf(renderer)).toEqual(['L', '7', 'M', '8']);
  });

  it('draws the glyphs only when asked', () => {
    const withGlyphs = render(
      <WeekStrip days={days.map(day => ({ ...day, glyph: '✓' }))} />,
    );
    expect(textsOf(withGlyphs).filter(text => text === '✓')).toHaveLength(2);
  });
});

describe('HomeHeader, PlacePill and SyncBanner', () => {
  it('the header is one element: name and role, with the initials and the logo for the eyes', () => {
    const renderer = render(
      <HomeHeader
        initials="AP"
        name="Ana Pérez"
        role="Residente"
        logo={ICON}
      />,
    );
    expect(
      renderer.root.find(node => node.props.accessible === true).props
        .accessibilityLabel,
    ).toBe('Ana Pérez. Residente');
    expect(textsOf(renderer)).toEqual(['AP', 'Residente']);
  });

  it('the place pill says where and opens nothing: no button, no chevron', () => {
    const renderer = render(
      <PlacePill label="0054 · Magangué Occidente" icon={ICON} />,
    );
    expect(buttonLabels(renderer)).toEqual([]);
    expect(textsOf(renderer)).toEqual(['0054 · Magangué Occidente']);
    expect(imagesHidden(renderer)).toBe(true);
  });

  it('the pending banner says what waits, and its action only when it has one', () => {
    const none = render(<SyncBanner title="Por enviar" line="2 guardados." />);
    expect(buttonLabels(none)).toEqual([]);
    const onPress = jest.fn();
    const withAction = render(
      <SyncBanner
        title="Por enviar"
        line="2 guardados."
        action={{ label: 'Enviar ahora', onPress }}
      />,
    );
    press(withAction, 'Enviar ahora');
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
