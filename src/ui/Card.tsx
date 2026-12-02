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
  /** Done the other way, as the attendance's exit card. */
  INDIGO = 'indigo',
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
  [CardVariant.INDIGO]: { title: TextTone.DEFAULT, body: TextTone.DEFAULT },
  [CardVariant.WARN]: { title: TextTone.DEFAULT, body: TextTone.WARNING },
  [CardVariant.NAVY]: { title: TextTone.ON_BRAND, body: TextTone.ON_BRAND },
};

export const CARD_STYLE = StyleSheet.create({
  [CardVariant.PLAIN]: {
    backgroundColor: JORNADA_COLORS.fondo,
    borderColor: JORNADA_COLORS.divisor,
  },
  [CardVariant.SKY]: {
    backgroundColor: JORNADA_COLORS.fondoSuave,
    borderColor: JORNADA_COLORS.cieloBorde,
  },
  [CardVariant.LIME]: {
    backgroundColor: JORNADA_COLORS.exitoFondo,
    borderColor: JORNADA_COLORS.acentoBorde,
  },
  [CardVariant.INDIGO]: {
    backgroundColor: JORNADA_COLORS.marcaSuave,
    borderColor: JORNADA_COLORS.foco,
  },
  [CardVariant.WARN]: {
    backgroundColor: JORNADA_COLORS.aviso,
    borderColor: JORNADA_COLORS.avisoTinta,
  },
  [CardVariant.NAVY]: {
    backgroundColor: JORNADA_COLORS.marca,
    borderColor: JORNADA_COLORS.marca,
  },
});

export const CARD_BASE = StyleSheet.create({
  card: {
    borderWidth: JORNADA_BORDER.tarjeta,
    borderRadius: JORNADA_RADIUS.tarjeta,
    paddingHorizontal: JORNADA_SPACE.lg,
    paddingVertical: JORNADA_SPACE.md,
    ...JORNADA_SHADOW.tarjeta,
  },
}).card;

/**
 * A card as the attendance draws them: opaque, rounded, a soft shadow and a
 * 1 dp border (in the sun the shadow does not show). An optional title, then
 * whatever goes inside, written in `CARD_TEXT[variant].body`.
 */
export function Card(props: {
  variant: CardVariant;
  title?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  const { variant, title } = props;
  return (
    <View testID="card" style={[CARD_BASE, CARD_STYLE[variant]]}>
      {title ? (
        <JText role={TextRole.LABEL} tone={CARD_TEXT[variant].title}>
          {title}
        </JText>
      ) : null}
      {props.children}
    </View>
  );
}
