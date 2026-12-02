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
import { PresenceIntroStep } from './presence-controller';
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
    // The card radius of this branch's tokens. Merging `ui-rediseno`: use
    // `JORNADA_RADIUS.tarjeta` there (its `control` is 9999, a pill).
    borderRadius: JORNADA_RADIUS.control,
    backgroundColor: JORNADA_COLORS.fondoSuave,
  },
  cardBody: { marginTop: JORNADA_SPACE.xs },
  line: { marginTop: JORNADA_SPACE.md },
  actions: { marginTop: JORNADA_SPACE.xl },
  gap: { height: JORNADA_SPACE.sm },
});

function Card(props: { title: string; body: string }): React.JSX.Element {
  return (
    <View style={styles.card}>
      <JText role={TextRole.LABEL}>{props.title}</JText>
      <View style={styles.cardBody}>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {props.body}
        </JText>
      </View>
    </View>
  );
}

/**
 * «Antes de empezar»: what the farm-entry record is, said once per person
 * before the system asks for the position (Google Play's prominent
 * disclosure). «ENTENDIDO, CONTINUAR» goes on to the system's dialog;
 * «Ahora no» leaves the app as it is. On Android 11+ a second step says what
 * the settings page that follows is for, before it opens. Either way the
 * person is never asked again by itself.
 */
export function PresenceIntroScreen(props: {
  step: PresenceIntroStep.INTRO | PresenceIntroStep.BACKGROUND;
  withAppClosed: boolean;
  onContinue: () => Promise<void>;
  onNotNow: () => void;
  onBackground: (goOn: boolean) => void;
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

  const intro = props.step === PresenceIntroStep.INTRO;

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
        {intro ? (
          <>
            <Card
              title={PRESENCE_INTRO_TEXTS.arrivalTitle}
              body={PRESENCE_INTRO_TEXTS.arrivalBody(props.withAppClosed)}
            />
            <Card
              title={PRESENCE_INTRO_TEXTS.recordTitle}
              body={PRESENCE_INTRO_TEXTS.recordBody}
            />
            <Card
              title={PRESENCE_INTRO_TEXTS.notFollowTitle}
              body={PRESENCE_INTRO_TEXTS.notFollowBody}
            />
          </>
        ) : (
          <View style={styles.line}>
            <JText role={TextRole.BODY_LG}>
              {PRESENCE_INTRO_TEXTS.backgroundLine}
            </JText>
          </View>
        )}
        <View style={styles.actions}>
          <BigActionButton
            label={
              intro
                ? PRESENCE_INTRO_TEXTS.continue
                : PRESENCE_INTRO_TEXTS.backgroundContinue
            }
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            busy={intro && busy}
            onPress={intro ? proceed : () => props.onBackground(true)}
          />
          <View style={styles.gap} />
          <BigActionButton
            label={PRESENCE_INTRO_TEXTS.notNow}
            variant={ButtonVariant.QUIET}
            size={ButtonSize.L}
            disabled={intro && busy}
            onPress={intro ? props.onNotNow : () => props.onBackground(false)}
          />
        </View>
      </ScrollView>
    </View>
  );
}
