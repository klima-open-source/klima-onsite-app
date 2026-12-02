/**
 * @jest-environment node
 */
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import { BackButton } from '../../src/ui/BackButton';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../src/ui/BigActionButton';
import { Card, CARD_TEXT, CardVariant } from '../../src/ui/Card';
import { JText } from '../../src/ui/JText';
import { MenuRow, MenuRowRole } from '../../src/ui/MenuRow';
import { RecordButton } from '../../src/ui/RecordButton';
import { ScreenHeader } from '../../src/ui/ScreenHeader';
import { Sheet } from '../../src/ui/Sheet';
import { BandTone, StatusBand } from '../../src/ui/StatusBand';
import { StatusCard } from '../../src/ui/StatusCard';
import { JORNADA_COLORS, TextRole } from '../../src/ui/tokens';
import { contrast } from '../../test-support/contrast';
import { render } from '../../test-support/screen';

/** WCAG AA for text: the floor every pair drawn by `src/ui` must clear. */
const TEXT_FLOOR = 4.5;

function styleOf(node: ReactTestInstance): Record<string, unknown> {
  return (StyleSheet.flatten(node.props.style) ?? {}) as Record<
    string,
    unknown
  >;
}

/** The colour behind a node: the nearest ancestor that paints one, else the screen. */
function backgroundBehind(node: ReactTestInstance, screen: string): string {
  for (let at: ReactTestInstance | null = node; at; at = at.parent) {
    if (typeof at.type !== 'string') continue;
    const background = styleOf(at).backgroundColor;
    if (typeof background === 'string' && /^#[0-9A-F]{6}$/i.test(background)) {
      return background;
    }
  }
  return screen;
}

/** Every text the element draws, with its colour, what is behind it and the ratio. */
function pairsOf(element: React.ReactElement, screen: string) {
  const renderer = render(element);
  return renderer.root
    .findAll(node => typeof node.type === 'string' && node.type === 'Text')
    .map(node => {
      const color = String(styleOf(node).color);
      const background = backgroundBehind(node, screen);
      return {
        text: String([node.props.children].flat(Infinity).join('')),
        color,
        background,
        ratio: contrast(color, background),
      };
    });
}

const noop = () => undefined;

/** Every piece of `src/ui` in every variant it has, on the screens it is drawn on. */
const PIECES: ReadonlyArray<[string, React.ReactElement]> = [
  ...Object.values(ButtonVariant).map(
    (variant): [string, React.ReactElement] => [
      `BigActionButton ${variant}`,
      <BigActionButton
        label="ENVIAR"
        sublabel="Con tu cara"
        variant={variant}
        size={ButtonSize.XL}
        onPress={noop}
      />,
    ],
  ),
  ...Object.values(BandTone).map((tone): [string, React.ReactElement] => [
    `StatusBand ${tone}`,
    <StatusBand
      text="Sin señal."
      tone={tone}
      actions={[{ label: 'Ver', onPress: noop }]}
    />,
  ]),
  ...Object.values(CardVariant).map((variant): [string, React.ReactElement] => [
    `Card ${variant}`,
    <Card variant={variant} title="Título">
      <JText role={TextRole.BODY} tone={CARD_TEXT[variant].body}>
        Cuerpo
      </JText>
    </Card>,
  ]),
  ...Object.values(CardVariant).map((variant): [string, React.ReactElement] => [
    `StatusCard ${variant}`,
    <StatusCard
      variant={variant}
      title="Avisos"
      line="Todo enviado"
      onPress={noop}
    />,
  ]),
  // Compositions: what goes inside each card that holds actions (a quiet link, an outlined button,
  // its body text). A navy card shows a value and holds no button: a dark quiet link on it would not read.
  ...Object.values(CardVariant)
    .filter(variant => variant !== CardVariant.NAVY)
    .map((variant): [string, React.ReactElement] => [
      `Card ${variant} with its buttons`,
      <Card variant={variant} title="Título">
        <JText role={TextRole.BODY} tone={CARD_TEXT[variant].body}>
          Cuerpo
        </JText>
        <BigActionButton
          label="Descartar"
          variant={ButtonVariant.QUIET}
          size={ButtonSize.L}
          onPress={noop}
        />
        <BigActionButton
          label="Reintentar"
          variant={ButtonVariant.OUTLINE}
          size={ButtonSize.L}
          onPress={noop}
        />
      </Card>,
    ]),
  [
    'RecordButton quiet',
    <RecordButton
      recording={false}
      quiet
      label="AUDIO"
      sublabel="Grabar otro audio"
      onPress={noop}
    />,
  ],
  [
    'RecordButton idle',
    <RecordButton
      recording={false}
      label="AUDIO"
      sublabel="Toca y habla"
      onPress={noop}
    />,
  ],
  [
    'RecordButton recording',
    <RecordButton
      recording
      label="1:12"
      sublabel="Toca para parar"
      onPress={noop}
    />,
  ],
  [
    'ScreenHeader',
    <ScreenHeader
      title="Avisos"
      subtitle="0054"
      back={{ label: 'Volver', onPress: noop }}
      trailing={<Text style={{ color: JORNADA_COLORS.sobreMarca }}>x</Text>}
    />,
  ],
  ['BackButton', <BackButton label="Volver" onPress={noop} />],
  [
    'MenuRow',
    <MenuRow
      icon="log-out"
      label="Cerrar sesión"
      detail="Ana"
      trailing="Ana"
      badge={2}
      role={MenuRowRole.BUTTON}
      action={{ label: 'Cambiar', onPress: noop }}
      onPress={noop}
    />,
  ],
  [
    'Sheet',
    <Sheet open onClose={noop} title="Menú">
      <JText role={TextRole.BODY}>contenido</JText>
    </Sheet>,
  ],
];

describe('contrast of what src/ui draws', () => {
  it.each([
    ['fondo', JORNADA_COLORS.fondo],
    ['fondoSuave', JORNADA_COLORS.fondoSuave],
  ])('on a %s screen, every text of every piece reaches 4.5:1', (_, screen) => {
    const failing = PIECES.flatMap(([name, element]) =>
      pairsOf(element, screen)
        .filter(pair => pair.ratio < TEXT_FLOOR)
        .map(
          pair =>
            `${name}: «${pair.text}» ${pair.color} on ${
              pair.background
            } (${pair.ratio.toFixed(2)})`,
        ),
    );
    expect(failing).toEqual([]);
  });

  it('the check sees what it should: every piece draws at least one text', () => {
    const empty = PIECES.filter(
      ([, element]) => pairsOf(element, JORNADA_COLORS.fondo).length === 0,
    ).map(([name]) => name);
    expect(empty).toEqual([]);
  });

  it('the check rejects a pair that does not reach the floor', () => {
    const [pair] = pairsOf(
      <Text style={{ color: JORNADA_COLORS.divisor }}>tenue</Text>,
      JORNADA_COLORS.fondo,
    );
    expect(pair.ratio).toBeLessThan(TEXT_FLOOR);
  });
});
