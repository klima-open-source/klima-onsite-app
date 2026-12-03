/**
 * @jest-environment node
 */
import React from 'react';
import { Image, StyleSheet } from 'react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import { HomeHeader } from '../../src/ui/HomeHeader';
import { PlacePill } from '../../src/ui/PlacePill';
import { RegistryCard, RegistryTone } from '../../src/ui/RegistryCard';
import { SyncBanner } from '../../src/ui/SyncBanner';
import { WeekDayState, WeekStrip } from '../../src/ui/WeekStrip';
import {
  buttonLabels,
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
  it('pending says «Pendiente»; its icon says nothing to a screen reader, and it is not a button', () => {
    const renderer = render(
      <RegistryCard
        tone={RegistryTone.ENTRY}
        title="Entrada"
        icon={ICON}
        doneAt={null}
        pendingLabel="Pendiente"
      />,
    );
    expect(buttonLabels(renderer)).toEqual([]);
    expect(textsOf(renderer)).toEqual(['Entrada', 'Pendiente']);
    expect(imagesHidden(renderer)).toBe(true);
    expect(
      renderer.root.find(
        node => typeof node.type === 'string' && node.props.accessible === true,
      ).props.accessibilityLabel,
    ).toBe('Entrada. Pendiente');
  });

  it('done, it says the time, in the lime of the entry and the indigo-light of the exit', () => {
    const colorOf = (tone: RegistryTone, title: string, at: string) => {
      const renderer = render(
        <RegistryCard
          tone={tone}
          title={title}
          icon={ICON}
          doneAt={at}
          pendingLabel="Pendiente"
        />,
      );
      const card = renderer.root.find(
        node => typeof node.type === 'string' && node.props.accessible === true,
      );
      return [card.props.accessibilityLabel, styleOf(card).backgroundColor];
    };
    const entry = colorOf(RegistryTone.ENTRY, 'Entrada', '7:02 a. m.');
    const exit = colorOf(RegistryTone.EXIT, 'Salida', '5:10 p. m.');
    expect(entry[0]).toBe('Entrada. 7:02 a. m.');
    expect(exit[0]).toBe('Salida. 5:10 p. m.');
    expect(entry[1]).not.toBe(exit[1]);
  });

  it('is 23 dp round with a soft shadow, as the attendance’s; inside another card it casts none', () => {
    const style = (inside: boolean) =>
      styleOf(
        render(
          <RegistryCard
            inside={inside}
            tone={RegistryTone.ENTRY}
            title="Entrada"
            icon={ICON}
            doneAt={null}
            pendingLabel="Pendiente"
          />,
        ).root.find(
          node =>
            typeof node.type === 'string' && node.props.accessible === true,
        ),
      );
    expect(style(false).borderRadius).toBe(23);
    expect(style(false).shadowOpacity).toBeLessThanOrEqual(0.07);
    expect(style(true).shadowOpacity).toBe(0);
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
