import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import {
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { PRESENCE_INTRO_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: {
    paddingHorizontal: SCREEN_GUTTER,
    paddingVertical: JORNADA_SPACE.xl,
  },
  card: {
    marginTop: JORNADA_SPACE.md,
    padding: JORNADA_SPACE.lg,
    borderRadius: JORNADA_RADIUS.control,
    backgroundColor: JORNADA_COLORS.fondoSuave,
  },
  cardBody: { marginTop: JORNADA_SPACE.xs },
  actions: { marginTop: JORNADA_SPACE.xl },
  gap: { height: JORNADA_SPACE.sm },
});

/**
 * «Antes de empezar»: what the farm-entry record is, said once per person
 * before the system asks for the position (Google Play's prominent
 * disclosure). «ENTENDIDO, CONTINUAR» goes on to the system's dialog;
 * «Ahora no» leaves the app as it is. Either way the person is never asked
 * again by itself.
 */
export function PresenceIntroScreen(props: {
  onContinue: () => Promise<void>;
  onNotNow: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const proceed = async () => {
    setBusy(true);
    try {
      await props.onContinue();
    } finally {
      // The screen usually goes away as soon as the answer is kept.
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <View
      style={[
        styles.screen,
        { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <JText role={TextRole.TITLE_XL} accessibilityRole="header">
          {PRESENCE_INTRO_TEXTS.title}
        </JText>
        {PRESENCE_INTRO_TEXTS.cards.map(card => (
          <View key={card.title} style={styles.card}>
            <JText role={TextRole.LABEL}>{card.title}</JText>
            <View style={styles.cardBody}>
              <JText role={TextRole.BODY} tone={TextTone.SOFT}>
                {card.body}
              </JText>
            </View>
          </View>
        ))}
        <View style={styles.actions}>
          <BigActionButton
            label={PRESENCE_INTRO_TEXTS.continue}
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            busy={busy}
            onPress={proceed}
          />
          <View style={styles.gap} />
          <BigActionButton
            label={PRESENCE_INTRO_TEXTS.notNow}
            variant={ButtonVariant.QUIET}
            size={ButtonSize.L}
            disabled={busy}
            onPress={props.onNotNow}
          />
        </View>
      </ScrollView>
    </View>
  );
}
