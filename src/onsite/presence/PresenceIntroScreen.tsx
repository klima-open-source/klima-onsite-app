import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { Card, CARD_TEXT, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
} from '../../ui/tokens';
import { PresenceIntroStep } from './presence-controller';
import { PRESENCE_INTRO_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
  cardBody: { marginTop: JORNADA_SPACE.xs },
  actions: { marginTop: JORNADA_SPACE.xl },
  buttonGap: { height: JORNADA_SPACE.sm },
});

function IntroCard(props: { title: string; body: string }): React.JSX.Element {
  return (
    <Card variant={CardVariant.SKY} title={props.title}>
      <View style={styles.cardBody}>
        <JText role={TextRole.BODY} tone={CARD_TEXT[CardVariant.SKY].body}>
          {props.body}
        </JText>
      </View>
    </Card>
  );
}

/**
 * «Antes de empezar»: what the farm-entry record is, said once per person
 * before the system asks for the position (Google Play's prominent
 * disclosure), in the Casa's skin: the light header, sky cards, the filled
 * button and the outline one. «ENTENDIDO, CONTINUAR» goes on to the system's
 * dialog; «Ahora no» leaves the app as it is. On Android 11+ a second step
 * says what the settings page that follows is for, before it opens. Either
 * way the person is never asked again by itself (only from «Qué registra la
 * app», when they ask).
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
    <View style={styles.screen}>
      <ScreenHeader title={PRESENCE_INTRO_TEXTS.title} />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        {intro ? (
          <>
            <IntroCard
              title={PRESENCE_INTRO_TEXTS.arrivalTitle}
              body={PRESENCE_INTRO_TEXTS.arrivalBody(props.withAppClosed)}
            />
            <View style={styles.gap} />
            <IntroCard
              title={PRESENCE_INTRO_TEXTS.recordTitle}
              body={PRESENCE_INTRO_TEXTS.recordBody}
            />
            <View style={styles.gap} />
            <IntroCard
              title={PRESENCE_INTRO_TEXTS.notFollowTitle}
              body={PRESENCE_INTRO_TEXTS.notFollowBody}
            />
          </>
        ) : (
          <JText role={TextRole.BODY_LG}>
            {PRESENCE_INTRO_TEXTS.backgroundLine}
          </JText>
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
          <View style={styles.buttonGap} />
          <BigActionButton
            label={PRESENCE_INTRO_TEXTS.notNow}
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.L}
            disabled={intro && busy}
            onPress={intro ? props.onNotNow : () => props.onBackground(false)}
          />
        </View>
      </ScrollView>
    </View>
  );
}
