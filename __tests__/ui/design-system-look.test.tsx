/**
 * @jest-environment node
 */
import React from 'react';
import { Image, StyleSheet, Text } from 'react-native';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../src/ui/BigActionButton';
import { CardVariant } from '../../src/ui/Card';
import { JText } from '../../src/ui/JText';
import { RegistryCard, RegistryTone } from '../../src/ui/RegistryCard';
import { StatusCard } from '../../src/ui/StatusCard';
import {
  ICON_STROKE,
  JORNADA_COLORS as C,
  JORNADA_FONT,
  TextRole,
} from '../../src/ui/tokens';
import { contrast } from '../../test-support/contrast';
import { render } from '../../test-support/screen';

const noop = () => undefined;

describe('the design-system look', () => {
  it('every text takes its family from the one font token (the system font today)', () => {
    const node = render(
      <JText role={TextRole.BODY}>Hola</JText>,
    ).root.findByType(Text);
    expect(StyleSheet.flatten(node.props.style)).toHaveProperty(
      'fontFamily',
      JORNADA_FONT.fontFamily,
    );
    expect(JORNADA_FONT.fontFamily).toBeUndefined();
  });

  it('a filled primary button writes in the action foreground (lime on navy), reading at 7:1', () => {
    const label = render(
      <BigActionButton
        label="MARCAR"
        variant={ButtonVariant.FILLED}
        size={ButtonSize.XL}
        onPress={noop}
      />,
    ).root.findByType(Text);
    expect(StyleSheet.flatten(label.props.style).color).toBe(C.sobreAccion);
    expect(contrast(C.sobreAccion, C.marca)).toBeGreaterThanOrEqual(7);
  });

  it('no card variant is filled navy: only actions are', () => {
    expect(Object.values(CardVariant)).toEqual([
      CardVariant.PLAIN,
      CardVariant.SKY,
      CardVariant.LIME,
      CardVariant.WARN,
    ]);
  });

  it('the attendance pictures are drawn in the one stroke colour', () => {
    const tints = [
      render(
        <RegistryCard
          tone={RegistryTone.ENTRY}
          title="Entrada"
          icon={1}
          doneAt={null}
          pendingLabel="Pendiente"
        />,
      ),
      render(
        <StatusCard
          variant={CardVariant.PLAIN}
          title="Avisos"
          line="Todo enviado"
          image={1}
          onPress={noop}
        />,
      ),
    ].map(
      screen =>
        StyleSheet.flatten(screen.root.findByType(Image).props.style).tintColor,
    );
    expect(tints).toEqual([ICON_STROKE, ICON_STROKE]);
    expect(ICON_STROKE).toBe(C.marca);
  });
});
