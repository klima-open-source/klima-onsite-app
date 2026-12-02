/**
 * @jest-environment node
 */
import React from 'react';
import { StatusBar, StyleSheet, Text } from 'react-native';
import { Card, CARD_TEST_ID, CARD_TEXT, CardVariant } from '../../src/ui/Card';
import { RecordButton } from '../../src/ui/RecordButton';
import { SCREEN_HEADER_TEST_ID, ScreenHeader } from '../../src/ui/ScreenHeader';
import {
  STATUS_CARD_BADGE_TEST_ID,
  StatusCard,
} from '../../src/ui/StatusCard';
import {
  JORNADA_BORDER,
  JORNADA_COLORS as C,
  JORNADA_SHADOW,
  TONE_COLOR,
} from '../../src/ui/tokens';
import { contrast } from '../../test-support/contrast';
import {
  buttonLabels,
  findButton,
  PHONE,
  press,
  render,
  textsOf,
} from '../../test-support/screen';

function flat(node: { props: { style?: unknown } }): Record<string, unknown> {
  const resolved =
    typeof node.props.style === 'function'
      ? (node.props.style as (s: { pressed: boolean }) => unknown)({
          pressed: false,
        })
      : node.props.style;
  return StyleSheet.flatten(resolved as never) ?? {};
}

/** The view a test id names. */
function byTestId(
  renderer: ReturnType<typeof render>,
  testID: string,
): ReturnType<ReturnType<typeof render>['root']['find']> {
  return renderer.root.find(
    node => typeof node.type === 'string' && node.props.testID === testID,
  );
}

describe('ScreenHeader', () => {
  it('leaves the status bar to the shell: it paints none of its own', () => {
    const renderer = render(<ScreenHeader title="Avisos" />);
    expect(renderer.root.findAllByType(StatusBar)).toEqual([]);
  });

  it('is light (white), under the status bar, with the title as the screen header and the subtitle below', () => {
    const renderer = render(
      <ScreenHeader
        title="0054 · Magangué Occ."
        subtitle="Reporte del mediodía"
      />,
    );
    const bar = byTestId(renderer, SCREEN_HEADER_TEST_ID);
    expect(flat(bar).backgroundColor).toBe(C.fondo);
    expect(flat(bar).paddingTop).toBeGreaterThanOrEqual(PHONE.insets.top);
    expect(textsOf(renderer)).toEqual([
      '0054 · Magangué Occ.',
      'Reporte del mediodía',
    ]);
    const header = renderer.root.find(
      node =>
        typeof node.type === 'string' &&
        node.props.accessibilityRole === 'header',
    );
    expect(header.props.children).toBe('0054 · Magangué Occ.');
    expect(buttonLabels(renderer)).toEqual([]);
  });

  it('with a way back, offers it as a 56 dp button that says where it goes', () => {
    const onPress = jest.fn();
    const renderer = render(
      <ScreenHeader title="Avisos" back={{ label: 'Volver', onPress }} />,
    );
    const back = findButton(renderer, 'Volver');
    expect(flat(back).minHeight).toBeGreaterThanOrEqual(56);
    expect(flat(back).minWidth).toBeGreaterThanOrEqual(56);
    press(renderer, 'Volver');
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('draws whatever goes at its right', () => {
    const renderer = render(
      <ScreenHeader title="Klima Onsite" trailing={<Text>LOGO</Text>} />,
    );
    expect(textsOf(renderer)).toContain('LOGO');
  });

  it('every text on it reaches 7:1 on white', () => {
    const renderer = render(<ScreenHeader title="A" subtitle="B" />);
    const colors = renderer.root
      .findAll(node => typeof node.type === 'string' && node.type === 'Text')
      .map(node => String(flat(node).color));
    expect(colors.every(color => contrast(color, C.fondo) >= 7)).toBe(true);
  });
});

describe('Card', () => {
  it('a card has a visible border besides its shadow, in every variant', () => {
    for (const variant of Object.values(CardVariant)) {
      const renderer = render(
        <Card variant={variant} title="Jornada">
          <Text>dentro</Text>
        </Card>,
      );
      const card = byTestId(renderer, CARD_TEST_ID);
      expect([variant, flat(card).borderWidth]).toEqual([
        variant,
        JORNADA_BORDER.tarjeta,
      ]);
      expect(flat(card).borderColor).toBeTruthy();
      expect(flat(card).shadowOpacity).toBe(
        JORNADA_SHADOW.tarjeta.shadowOpacity,
      );
      expect(textsOf(renderer)).toEqual(['Jornada', 'dentro']);
    }
  });

  it('the variants wear the colours of the design', () => {
    const background = (variant: CardVariant) =>
      flat(byTestId(render(<Card variant={variant} />), CARD_TEST_ID))
        .backgroundColor;
    expect(background(CardVariant.PLAIN)).toBe(C.fondo);
    expect(background(CardVariant.SKY)).toBe(C.fondoSuave);
    expect(background(CardVariant.LIME)).toBe(C.exitoFondo);
    expect(background(CardVariant.WARN)).toBe(C.aviso);
    expect(background(CardVariant.NAVY)).toBe(C.marca);
  });

  it('the title and the body of every variant reach 7:1 on its background', () => {
    const failing = Object.values(CardVariant).flatMap(variant => {
      const backgroundColor = String(
        flat(byTestId(render(<Card variant={variant} />), CARD_TEST_ID))
          .backgroundColor,
      );
      return (['title', 'body'] as const)
        .filter(
          part =>
            contrast(TONE_COLOR[CARD_TEXT[variant][part]], backgroundColor) < 7,
        )
        .map(part => `${variant} ${part}`);
    });
    expect(failing).toEqual([]);
  });
});

describe('StatusCard', () => {
  it('is one button: its title and its line spoken together, a chevron, at least 56 dp', () => {
    const onPress = jest.fn();
    const renderer = render(
      <StatusCard
        variant={CardVariant.LIME}
        title="Jornada"
        line="Marca tu entrada y tu salida"
        onPress={onPress}
      />,
    );
    expect(buttonLabels(renderer)).toEqual([
      'Jornada. Marca tu entrada y tu salida',
    ]);
    const card = findButton(renderer, 'Jornada');
    expect(flat(card).minHeight).toBeGreaterThanOrEqual(56);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining(['Jornada', 'Marca tu entrada y tu salida']),
    );
    press(renderer, 'Jornada');
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('disabled refuses the press and says so', () => {
    const onPress = jest.fn();
    const renderer = render(
      <StatusCard
        variant={CardVariant.PLAIN}
        title="Avisos"
        line="Todo enviado"
        onPress={onPress}
        disabled
      />,
    );
    const card = findButton(renderer, 'Avisos');
    expect(card.props.accessibilityState).toMatchObject({ disabled: true });
    expect(card.props.disabled).toBe(true);
  });
});

describe('StatusCard: its count of what is new', () => {
  it('a navy circle of 32 dp with the number at 18 sp, which a screen reader hears in words', () => {
    const renderer = render(
      <StatusCard
        variant={CardVariant.PLAIN}
        title="Avisos"
        line="Resuelto: cable 4 mm"
        badge={{ count: 2, label: '2 nuevos' }}
        onPress={jest.fn()}
      />,
    );
    expect(buttonLabels(renderer)).toEqual([
      'Avisos. 2 nuevos. Resuelto: cable 4 mm',
    ]);
    const badge = byTestId(renderer, STATUS_CARD_BADGE_TEST_ID);
    const style = flat(badge);
    expect(style.backgroundColor).toBe(C.marca);
    expect(Number(style.minWidth)).toBeGreaterThanOrEqual(32);
    expect(Number(style.height)).toBe(32);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining(['Avisos', '2', 'Resuelto: cable 4 mm']),
    );
    expect(
      contrast(TONE_COLOR.on_brand, String(style.backgroundColor)),
    ).toBeGreaterThanOrEqual(7);
  });

  it('nothing new, no circle: never a dot without a number', () => {
    const renderer = render(
      <StatusCard
        variant={CardVariant.PLAIN}
        title="Avisos"
        line="Todo enviado"
        onPress={jest.fn()}
      />,
    );
    expect(
      renderer.root.findAll(
        node => node.props.testID === STATUS_CARD_BADGE_TEST_ID,
      ),
    ).toEqual([]);
  });
});

describe('RecordButton', () => {
  it('idle: a navy circle with a lime ring, its verb and what a tap does', () => {
    const onPress = jest.fn();
    const renderer = render(
      <RecordButton
        recording={false}
        label="AUDIO"
        sublabel="Toca y habla"
        onPress={onPress}
      />,
    );
    const button = findButton(renderer, 'AUDIO');
    const style = flat(button);
    expect(style.backgroundColor).toBe(C.marca);
    expect(style.borderColor).toBe(C.acento);
    expect(style.width).toBe(style.height);
    expect(style.borderRadius).toBe(Number(style.width) / 2);
    expect(Number(style.width)).toBeGreaterThanOrEqual(144);
    expect(button.props.accessibilityLabel).toBe('AUDIO. Toca y habla');
    press(renderer, 'AUDIO');
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('recording: red with a white ring, the clock and how to stop', () => {
    const renderer = render(
      <RecordButton
        recording
        label="1:12"
        sublabel="Toca para parar"
        onPress={jest.fn()}
      />,
    );
    const button = findButton(renderer, '1:12');
    expect(flat(button).backgroundColor).toBe(C.grabando);
    expect(flat(button).borderColor).toBe(C.sobreMarca);
    expect(textsOf(renderer)).toEqual(['1:12', 'Toca para parar']);
  });

  it('quiet, when another action is the one to take: white with a navy ring, still legible', () => {
    const renderer = render(
      <RecordButton
        recording={false}
        quiet
        label="AUDIO"
        sublabel="Grabar segundo audio"
        onPress={jest.fn()}
      />,
    );
    const style = flat(findButton(renderer, 'AUDIO'));
    expect(style.backgroundColor).toBe(C.fondo);
    expect(style.borderColor).toBe(C.marca);
    const colors = renderer.root
      .findAll(node => typeof node.type === 'string' && node.type === 'Text')
      .map(node => String(flat(node).color))
      .filter(color => color !== C.marca);
    expect(colors.every(color => contrast(color, C.fondo) >= 7)).toBe(true);
  });

  it('its two texts stay inside the circle: centred, the verb on one line; neither shrinks under the field’s 18 sp — the hint wraps (M-R2-3)', () => {
    const renderer = render(
      <RecordButton
        recording={false}
        label="AUDIO"
        sublabel="Grabar segundo audio"
        onPress={jest.fn()}
      />,
    );
    const text = (children: string) =>
      renderer.root.find(
        node =>
          typeof node.type === 'string' &&
          node.type === 'Text' &&
          node.props.children === children,
      );
    expect(text('AUDIO').props.numberOfLines).toBe(1);
    // Only FOTO and ENVIAR shrink to fit; nothing in the circle does.
    expect(text('AUDIO').props.adjustsFontSizeToFit).toBeUndefined();
    expect(text('Grabar segundo audio').props.adjustsFontSizeToFit).toBeUndefined();
    expect(text('Grabar segundo audio').props.numberOfLines).toBeUndefined();
    expect(flat(text('Grabar segundo audio')).textAlign).toBe('center');
  });

  it('disabled refuses the press', () => {
    const onPress = jest.fn();
    const renderer = render(
      <RecordButton
        recording={false}
        label="AUDIO"
        sublabel="Toca y habla"
        onPress={onPress}
        disabled
      />,
    );
    const button = findButton(renderer, 'AUDIO');
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(button.props.disabled).toBe(true);
  });
});
