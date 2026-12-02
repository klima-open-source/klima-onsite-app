import React from 'react';
import { StyleSheet, View } from 'react-native';
import { JText } from './JText';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SHADOW,
  JORNADA_SPACE,
  TextRole,
  TextTone,
} from './tokens';

export enum CardVariant {
  PLAIN = 'plain',
  /** Information. */
  SKY = 'sky',
  /** Done, as the attendance's entry card. */
  LIME = 'lime',
  /** Something to look at. */
  WARN = 'warn',
  /** The value of something, at a glance. */
  NAVY = 'navy',
}

/** The tones of a card's title and body: each reaches 7:1 on its background. */
export const CARD_TEXT: Record<
  CardVariant,
  { title: TextTone; body: TextTone }
> = {
  [CardVariant.PLAIN]: { title: TextTone.DEFAULT, body: TextTone.SOFT },
  [CardVariant.SKY]: { title: TextTone.DEFAULT, body: TextTone.SOFT },
  [CardVariant.LIME]: { title: TextTone.DEFAULT, body: TextTone.SOFT },
  [CardVariant.WARN]: { title: TextTone.DEFAULT, body: TextTone.WARNING },
  [CardVariant.NAVY]: { title: TextTone.ON_BRAND, body: TextTone.ON_BRAND },
};

export const CARD_STYLE = StyleSheet.create({
  [CardVariant.PLAIN]: {
    backgroundColor: JORNADA_COLORS.fondo,
    borderColor: JORNADA_COLORS.divisorSuave,
  },
  [CardVariant.SKY]: {
    backgroundColor: JORNADA_COLORS.fondoSuave,
    borderColor: JORNADA_COLORS.cieloBorde,
  },
  [CardVariant.LIME]: {
    backgroundColor: JORNADA_COLORS.exitoFondo,
    borderColor: JORNADA_COLORS.acentoBorde,
  },
  [CardVariant.WARN]: {
    backgroundColor: JORNADA_COLORS.aviso,
    borderColor: JORNADA_COLORS.avisoBorde,
  },
  [CardVariant.NAVY]: {
    backgroundColor: JORNADA_COLORS.marca,
    borderColor: JORNADA_COLORS.marca,
  },
});

/** What the tests find a card by. */
export const CARD_TEST_ID = 'card';

export const CARD_BASE = StyleSheet.create({
  card: {
    borderWidth: JORNADA_BORDER.tarjeta,
    borderRadius: JORNADA_RADIUS.tarjeta,
    paddingHorizontal: JORNADA_SPACE.lg,
    paddingVertical: JORNADA_SPACE.lg,
    ...JORNADA_SHADOW.tarjeta,
  },
}).card;

/**
 * A card as the attendance draws them: opaque, 23 dp round, a soft shadow and
 * a faint 1 dp edge — no hard border: the title and the text carry the state. An optional title, then
 * whatever goes inside, written in `CARD_TEXT[variant].body`.
 */
export function Card(props: {
  variant: CardVariant;
  title?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  const { variant, title } = props;
  return (
    <View testID={CARD_TEST_ID} style={[CARD_BASE, CARD_STYLE[variant]]}>
      {title ? (
        <JText role={TextRole.LABEL} tone={CARD_TEXT[variant].title}>
          {title}
        </JText>
      ) : null}
      {props.children}
    </View>
  );
}
